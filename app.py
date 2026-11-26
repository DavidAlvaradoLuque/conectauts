"""
ConectaUTS + Conecta AI (Flask + Supabase)

Estudiantes:
  POST /api/auth/registro | /api/auth/login | /api/auth/logout   cuenta
  GET  /api/me                          usuario con sesión
  GET  /api/solicitudes                 sus citas, tutorías y beneficios
  POST /api/citas | /api/tutorias | /api/beneficios
  POST /api/solicitudes/<tipo>/<id>/cancelar
Administrativos:
  GET  /api/auth/accesos                cuentas administrativas (acceso rápido)
  GET  /api/admin/resumen               indicadores y datos de los gráficos
  GET  /api/admin/solicitudes           lista para gestionar (filtros: tipo, estado, q)
  POST /api/admin/solicitudes/<tipo>/<id>/estado
Asistente:
  POST /api/chat                        Conecta AI (intermediario hacia OpenRouter)
Otros:
  GET  /  y  /health

Variables de entorno (.env): OPENROUTER_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY,
FLASK_SECRET_KEY y ADMIN_PASSWORD (contraseña de las cuentas administrativas).
"""
import os
import re
import threading
import time
from collections import Counter, defaultdict, deque
from datetime import date, datetime, timedelta, timezone

import requests
from flask import Flask, jsonify, render_template, request, session
from werkzeug.security import check_password_hash, generate_password_hash

app = Flask(__name__)

# ---------------- Configuración ----------------
API_KEY = os.environ.get("OPENROUTER_API_KEY", "").strip()
MODEL = os.environ.get("OPENROUTER_MODEL", "google/gemini-2.5-flash-lite")
MAX_TOKENS = int(os.environ.get("MAX_TOKENS", "700"))
RATE_LIMIT = int(os.environ.get("RATE_LIMIT_PER_MIN", "20"))
AUTH_LIMIT = int(os.environ.get("AUTH_LIMIT_PER_MIN", "30"))
UPSTREAM_URL = os.environ.get("OPENROUTER_URL", "https://openrouter.ai/api/v1/chat/completions")
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "").strip()
DB_ENABLED = bool(SUPABASE_URL and SUPABASE_KEY)

app.config.update(
    SECRET_KEY=os.environ.get("FLASK_SECRET_KEY") or os.urandom(32),
    MAX_CONTENT_LENGTH=64 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("COOKIE_SECURE", "0") == "1",
    PERMANENT_SESSION_LIFETIME=timedelta(days=7),
)

BOGOTA = timezone(timedelta(hours=-5))  # Colombia no usa horario de verano
EMAIL_RE = re.compile(r"^[^@\s]+@(correo\.)?uts\.edu\.co$", re.I)
TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
SERVICIOS_SALUD = ["Medicina general", "Odontología", "Psicología", "Fisioterapia", "Enfermería"]
TIPOS_TUTORIA = ["Tutoría con docente", "Monitoría con par"]
MODALIDADES = ["Presencial", "Virtual"]
BENEFICIOS = [
    "Matrícula gratuita (Puedo Estudiar)",
    "Beca por excelencia académica",
    "Auxiliatura",
    "Convenio con alcaldía o Gobernación",
    "Apoyo socioeconómico",
]
TABLAS = {"citas": "citas_salud", "tutorias": "tutorias", "beneficios": "solicitudes_beneficio"}

# Cuentas administrativas: se crean solas al arrancar, con la contraseña ADMIN_PASSWORD.
ADMINS = [
    {"correo": "admin@uts.edu.co", "nombre": "Administración ConectaUTS", "area": "todas"},
    {"correo": "bienestar@uts.edu.co", "nombre": "Bienestar Institucional", "area": "salud"},
    {"correo": "academico@uts.edu.co", "nombre": "Desarrollo Académico", "area": "academico"},
    {"correo": "beneficios@uts.edu.co", "nombre": "Apoyo Socioeconómico", "area": "beneficios"},
]
ADMIN_EMAILS = {a["correo"] for a in ADMINS}
AREA_TIPOS = {
    "todas": ["citas", "tutorias", "beneficios"],
    "salud": ["citas"],
    "academico": ["tutorias"],
    "beneficios": ["beneficios"],
}
# Cambios de estado permitidos para el personal administrativo.
TRANSICIONES = {
    "citas": {"pendiente": ["confirmada", "cancelada"], "confirmada": ["atendida", "cancelada"]},
    "tutorias": {"pendiente": ["confirmada", "cancelada"], "confirmada": ["atendida", "cancelada"]},
    "beneficios": {"radicada": ["en revisión", "aprobada", "rechazada"], "en revisión": ["aprobada", "rechazada"]},
}
REQUIERE_OBSERVACION = {"rechazada", "cancelada"}


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


@app.errorhandler(ApiError)
def handle_api_error(err):
    return jsonify({"error": {"message": err.message}}), err.status


@app.errorhandler(413)
def too_large(_):
    return jsonify({"error": {"message": "La solicitud es demasiado grande."}}), 413


@app.after_request
def security_headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


# ---------------- Límite de peticiones ----------------
_hits = defaultdict(deque)
_hits_lock = threading.Lock()


def client_ip():
    # La app se expone directo (sin proxy): se usa la IP real de la conexión.
    # No se confía en X-Forwarded-For porque cualquiera puede falsificarlo.
    return request.remote_addr or "desconocida"


def check_rate(bucket, limit):
    key = f"{bucket}:{client_ip()}"
    now = time.time()
    with _hits_lock:
        q = _hits[key]
        while q and now - q[0] > 60:
            q.popleft()
        q.append(now)
        if len(q) > limit:
            raise ApiError(429, "Demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.")


# ---------------- Cliente de Supabase (REST) ----------------
def sb(method, table, params=None, body=None, prefer=None, timeout=10):
    if not DB_ENABLED:
        raise ApiError(503, "La base de datos no está configurada en el servidor (SUPABASE_URL y SUPABASE_SERVICE_KEY).")
    headers = {"apikey": SUPABASE_KEY, "Content-Type": "application/json"}
    if SUPABASE_KEY.startswith("eyJ"):  # clave service_role antigua (JWT)
        headers["Authorization"] = f"Bearer {SUPABASE_KEY}"
    if prefer:
        headers["Prefer"] = prefer
    try:
        r = requests.request(method, f"{SUPABASE_URL}/rest/v1/{table}", params=params, json=body,
                             headers=headers, timeout=timeout)
    except requests.RequestException as exc:
        app.logger.error("Supabase sin conexión: %s", exc)
        raise ApiError(502, "No se pudo conectar con la base de datos. Inténtalo en unos minutos.")
    if r.status_code >= 400:
        info = {}
        try:
            info = r.json()
        except ValueError:
            pass
        if info.get("code") == "23505":
            raise ApiError(409, "duplicado")
        app.logger.error("Supabase %s %s -> %s %s", method, table, r.status_code, r.text[:300])
        raise ApiError(502, "La base de datos rechazó la operación. Revisa los datos e inténtalo de nuevo.")
    return r.json() if r.content else None


# ---------------- Utilidades ----------------
def now_iso():
    return datetime.now(timezone.utc).isoformat()


def body_json():
    if not request.is_json:
        raise ApiError(415, "Envía los datos en formato JSON.")
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "Datos inválidos.")
    return data


def text(data, key, label, required=True, min_len=1, max_len=500):
    value = str(data.get(key) or "").strip()
    if not value:
        if required:
            raise ApiError(400, f"Falta {label}.")
        return None
    if len(value) < min_len:
        raise ApiError(400, f"{label.capitalize()} debe tener al menos {min_len} caracteres.")
    if len(value) > max_len:
        raise ApiError(400, f"{label.capitalize()} admite máximo {max_len} caracteres.")
    return value


def choice(data, key, options, label):
    value = str(data.get(key) or "").strip()
    if value not in options:
        raise ApiError(400, f"Elige {label} de la lista.")
    return value


def integer(data, key, lo, hi, label):
    try:
        value = int(data.get(key))
    except (TypeError, ValueError):
        raise ApiError(400, f"Escribe {label} como número.")
    if not lo <= value <= hi:
        raise ApiError(400, f"{label.capitalize()} debe estar entre {lo} y {hi}.")
    return value


def fecha_hora(data):
    """Valida fecha y hora de una cita: lunes a sábado, 7:00 a 18:30, hasta 60 días."""
    try:
        f = date.fromisoformat(str(data.get("fecha") or ""))
    except ValueError:
        raise ApiError(400, "Elige una fecha válida.")
    m = TIME_RE.match(str(data.get("hora") or ""))
    if not m:
        raise ApiError(400, "Elige una hora válida.")
    hh, mm = int(m.group(1)), int(m.group(2))
    ahora = datetime.now(BOGOTA)
    if f.weekday() == 6:
        raise ApiError(400, "No hay atención los domingos. Elige otro día.")
    if f < ahora.date() or (f == ahora.date() and (hh, mm) <= (ahora.hour, ahora.minute)):
        raise ApiError(400, "La fecha y hora ya pasaron. Elige un horario futuro.")
    if f > ahora.date() + timedelta(days=60):
        raise ApiError(400, "Solo puedes agendar con hasta 60 días de anticipación.")
    if not (7 <= hh <= 18) or mm not in (0, 30) or (hh == 18 and mm > 30):
        raise ApiError(400, "El horario de atención es de 7:00 a. m. a 6:30 p. m., cada 30 minutos.")
    return f.isoformat(), f"{hh:02d}:{mm:02d}"


def local_date(ts):
    try:
        return datetime.fromisoformat(str(ts).replace("Z", "+00:00")).astimezone(BOGOTA).date()
    except ValueError:
        return None


def public_user(row):
    return {"id": row["id"], "nombre": row["nombre"], "correo": row["correo"], "programa": row.get("programa"),
            "rol": row.get("rol") or "estudiante", "area": row.get("area")}


def start_session(row):
    session.clear()
    session.permanent = True
    session["uid"] = row["id"]
    session["user"] = public_user(row)


def current_user():
    if not session.get("uid"):
        raise ApiError(401, "Inicia sesión para continuar.")
    return session["user"]


def require_student():
    user = current_user()
    if user.get("rol") == "admin":
        raise ApiError(403, "Las cuentas administrativas gestionan solicitudes; no pueden crearlas.")
    return user


def require_admin():
    user = current_user()
    if user.get("rol") != "admin":
        raise ApiError(403, "Esta sección es solo para personal administrativo.")
    return user


def admin_tipos(user):
    return AREA_TIPOS.get(user.get("area") or "", [])


# ---------------- Cuentas administrativas ----------------
_admin_state = {"ready": False, "msg": "pendiente"}


def ensure_admins():
    """Crea o actualiza las cuentas administrativas con ADMIN_PASSWORD."""
    if not DB_ENABLED:
        _admin_state["msg"] = "sin base de datos"
        return False
    if len(ADMIN_PASSWORD) < 8:
        _admin_state["msg"] = "falta ADMIN_PASSWORD (mínimo 8 caracteres)"
        return False
    for a in ADMINS:
        rows = sb("GET", "usuarios", params={"select": "id,rol,area,nombre,password_hash", "correo": f"eq.{a['correo']}"})
        if not rows:
            sb("POST", "usuarios", body={"nombre": a["nombre"], "correo": a["correo"], "rol": "admin", "area": a["area"],
                                         "password_hash": generate_password_hash(ADMIN_PASSWORD)})
            continue
        row = rows[0]
        if row.get("rol") != "admin":
            app.logger.warning("El correo %s ya es de un estudiante; no se convierte en administrador.", a["correo"])
            continue
        changes = {}
        if not check_password_hash(row["password_hash"], ADMIN_PASSWORD):
            changes["password_hash"] = generate_password_hash(ADMIN_PASSWORD)
        if row.get("area") != a["area"]:
            changes["area"] = a["area"]
        if changes:
            sb("PATCH", "usuarios", params={"id": f"eq.{row['id']}"}, body=changes)
    _admin_state.update(ready=True, msg="listas")
    return True


def _admins_worker():
    for _ in range(8):
        try:
            if ensure_admins() or not DB_ENABLED or len(ADMIN_PASSWORD) < 8:
                return
        except ApiError as err:
            _admin_state["msg"] = f"error: {err.message}"
        time.sleep(10)


threading.Thread(target=_admins_worker, daemon=True).start()


# ---------------- Páginas ----------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    db = False
    if DB_ENABLED:
        try:
            sb("GET", "usuarios", params={"select": "id", "limit": "1"}, timeout=5)
            db = True
        except ApiError:
            db = False
    if db and not _admin_state["ready"]:
        try:
            ensure_admins()
        except ApiError as err:
            _admin_state["msg"] = f"error: {err.message}"
    return jsonify({"ok": True, "ai": bool(API_KEY), "db": db, "admins": _admin_state["ready"]})


# ---------------- Autenticación ----------------
@app.route("/api/me")
def me():
    return jsonify({"user": session.get("user") if session.get("uid") else None, "db": DB_ENABLED})


@app.route("/api/auth/accesos")
def accesos():
    """Cuentas administrativas para el acceso rápido (sin contraseñas)."""
    return jsonify({"cuentas": [{"correo": a["correo"], "nombre": a["nombre"], "area": a["area"]} for a in ADMINS],
                    "activas": _admin_state["ready"]})


@app.route("/api/auth/registro", methods=["POST"])
def registro():
    check_rate("auth", AUTH_LIMIT)
    data = body_json()
    nombre = text(data, "nombre", "tu nombre", min_len=2, max_len=120)
    correo = text(data, "correo", "tu correo", max_len=160).lower()
    if not EMAIL_RE.match(correo):
        raise ApiError(400, "Usa tu correo institucional (@correo.uts.edu.co).")
    if correo in ADMIN_EMAILS:
        raise ApiError(409, "Ese correo está reservado para una cuenta administrativa.")
    password = str(data.get("password") or "")
    if len(password) < 8:
        raise ApiError(400, "La contraseña debe tener al menos 8 caracteres.")
    if len(password) > 128:
        raise ApiError(400, "La contraseña es demasiado larga.")
    programa = text(data, "programa", "tu programa", required=False, max_len=160)
    try:
        rows = sb("POST", "usuarios", prefer="return=representation", body={
            "nombre": nombre, "correo": correo, "programa": programa,
            "password_hash": generate_password_hash(password),
        })
    except ApiError as err:
        if err.message == "duplicado":
            raise ApiError(409, "Ya existe una cuenta con ese correo. Inicia sesión.")
        raise
    start_session(rows[0])
    return jsonify({"user": public_user(rows[0])}), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    check_rate("auth", AUTH_LIMIT)
    data = body_json()
    correo = str(data.get("correo") or "").strip().lower()
    password = str(data.get("password") or "")
    if not correo or not password:
        raise ApiError(400, "Escribe tu correo y tu contraseña.")
    rows = sb("GET", "usuarios", params={"select": "*", "correo": f"eq.{correo}", "limit": "1"})
    if not rows or not check_password_hash(rows[0]["password_hash"], password):
        raise ApiError(401, "Correo o contraseña incorrectos.")
    start_session(rows[0])
    return jsonify({"user": public_user(rows[0])})


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"ok": True})


# ---------------- Solicitudes del estudiante ----------------
@app.route("/api/solicitudes")
def listar_solicitudes():
    uid = require_student()["id"]
    base = {"usuario_id": f"eq.{uid}", "select": "*"}
    return jsonify({
        "citas": sb("GET", "citas_salud", params={**base, "order": "fecha.desc,hora.desc", "limit": "50"}),
        "tutorias": sb("GET", "tutorias", params={**base, "order": "fecha.desc,hora.desc", "limit": "50"}),
        "beneficios": sb("GET", "solicitudes_beneficio", params={**base, "order": "creado_en.desc", "limit": "50"}),
    })


@app.route("/api/citas", methods=["POST"])
def crear_cita():
    uid = require_student()["id"]
    check_rate("crear", 15)
    data = body_json()
    f, h = fecha_hora(data)
    row = {
        "usuario_id": uid,
        "servicio": choice(data, "servicio", SERVICIOS_SALUD, "un servicio"),
        "fecha": f, "hora": h,
        "motivo": text(data, "motivo", "el motivo", required=False, max_len=500),
    }
    try:
        rows = sb("POST", "citas_salud", body=row, prefer="return=representation")
    except ApiError as err:
        if err.message == "duplicado":
            raise ApiError(409, "Ese horario ya está ocupado para este servicio. Elige otra hora.")
        raise
    return jsonify({"item": rows[0]}), 201


@app.route("/api/tutorias", methods=["POST"])
def crear_tutoria():
    uid = require_student()["id"]
    check_rate("crear", 15)
    data = body_json()
    f, h = fecha_hora(data)
    row = {
        "usuario_id": uid,
        "tipo": choice(data, "tipo", TIPOS_TUTORIA, "el tipo de acompañamiento"),
        "asignatura": text(data, "asignatura", "la asignatura", min_len=2, max_len=120),
        "modalidad": choice(data, "modalidad", MODALIDADES, "la modalidad"),
        "fecha": f, "hora": h,
        "tema": text(data, "tema", "el tema", required=False, max_len=500),
    }
    rows = sb("POST", "tutorias", body=row, prefer="return=representation")
    return jsonify({"item": rows[0]}), 201


@app.route("/api/beneficios", methods=["POST"])
def crear_beneficio():
    uid = require_student()["id"]
    check_rate("crear", 15)
    data = body_json()
    beneficio = choice(data, "beneficio", BENEFICIOS, "un beneficio")
    abiertas = sb("GET", "solicitudes_beneficio", params={
        "select": "id", "usuario_id": f"eq.{uid}", "beneficio": f"eq.{beneficio}",
        "estado": 'in.("radicada","en revisión")', "limit": "1"})
    if abiertas:
        raise ApiError(409, "Ya tienes una solicitud abierta para ese beneficio. Revísala en Mis solicitudes.")
    row = {
        "usuario_id": uid,
        "beneficio": beneficio,
        "programa": text(data, "programa", "tu programa", min_len=2, max_len=160),
        "semestre": integer(data, "semestre", 1, 12, "el semestre"),
        "estrato": integer(data, "estrato", 1, 6, "el estrato"),
        "motivo": text(data, "motivo", "el motivo", min_len=10, max_len=1000),
    }
    rows = sb("POST", "solicitudes_beneficio", body=row, prefer="return=representation")
    return jsonify({"item": rows[0]}), 201


def valid_item(tipo, item_id):
    if tipo not in TABLAS or not re.fullmatch(r"[0-9a-fA-F-]{36}", item_id):
        raise ApiError(404, "Solicitud no encontrada.")


@app.route("/api/solicitudes/<tipo>/<item_id>/cancelar", methods=["POST"])
def cancelar(tipo, item_id):
    uid = require_student()["id"]
    valid_item(tipo, item_id)
    cancelables = 'in.("radicada","en revisión")' if tipo == "beneficios" else 'in.("pendiente","confirmada")'
    rows = sb("PATCH", TABLAS[tipo], body={"estado": "cancelada", "actualizado_en": now_iso()},
              prefer="return=representation",
              params={"id": f"eq.{item_id}", "usuario_id": f"eq.{uid}", "estado": cancelables})
    if not rows:
        raise ApiError(409, "Esta solicitud ya no se puede cancelar.")
    return jsonify({"item": rows[0]})


# ---------------- Panel administrativo ----------------
def attach_students(rows):
    ids = sorted({r["usuario_id"] for r in rows if r.get("usuario_id")})
    people = {}
    for i in range(0, len(ids), 100):
        chunk = ids[i:i + 100]
        for u in sb("GET", "usuarios", params={"select": "id,nombre,correo,programa", "id": f"in.({','.join(chunk)})"}):
            people[u["id"]] = {"nombre": u["nombre"], "correo": u["correo"], "programa": u.get("programa")}
    for r in rows:
        r["estudiante"] = people.get(r.get("usuario_id"), {"nombre": "Usuario eliminado", "correo": "", "programa": None})
    return rows


@app.route("/api/admin/solicitudes")
def admin_listar():
    user = require_admin()
    tipos = admin_tipos(user)
    tipo = request.args.get("tipo") or tipos[0]
    if tipo not in tipos:
        raise ApiError(403, "Tu área no gestiona ese tipo de solicitud.")
    params = {"select": "*", "order": "creado_en.desc", "limit": "300"}
    estado = request.args.get("estado")
    if estado:
        params["estado"] = f"eq.{estado}"
    rows = attach_students(sb("GET", TABLAS[tipo], params=params))
    q = (request.args.get("q") or "").strip().lower()
    if q:
        def blob(r):
            e = r["estudiante"]
            return " ".join(str(v) for v in [e["nombre"], e["correo"], e.get("programa"), r.get("servicio"),
                                              r.get("asignatura"), r.get("beneficio"), r.get("motivo"), r.get("tema")] if v).lower()
        rows = [r for r in rows if q in blob(r)]
    return jsonify({"tipo": tipo, "items": rows, "transiciones": TRANSICIONES[tipo]})


@app.route("/api/admin/resumen")
def admin_resumen():
    user = require_admin()
    tipos = admin_tipos(user)
    hoy = datetime.now(BOGOTA).date()
    dias = [hoy - timedelta(days=i) for i in range(13, -1, -1)]
    data = {}
    for t in tipos:
        cols = {"citas": "id,servicio,fecha,estado,creado_en,actualizado_en",
                "tutorias": "id,tipo,asignatura,modalidad,fecha,estado,creado_en,actualizado_en",
                "beneficios": "id,beneficio,estado,creado_en,actualizado_en"}[t]
        data[t] = sb("GET", TABLAS[t], params={"select": cols, "limit": "5000"})

    abiertos = {"citas": ("pendiente",), "tutorias": ("pendiente",), "beneficios": ("radicada", "en revisión")}
    resueltos = {"citas": ("atendida",), "tutorias": ("atendida",), "beneficios": ("aprobada",)}
    por_atender = sum(1 for t, rows in data.items() for r in rows if r["estado"] in abiertos[t])
    para_hoy = sum(1 for t in ("citas", "tutorias") for r in data.get(t, [])
                   if r.get("fecha") == hoy.isoformat() and r["estado"] in ("pendiente", "confirmada"))
    resueltos_mes = 0
    for t, rows in data.items():
        for r in rows:
            d = local_date(r.get("actualizado_en")) if r.get("actualizado_en") else None
            if r["estado"] in resueltos[t] and d and d.year == hoy.year and d.month == hoy.month:
                resueltos_mes += 1
    estudiantes = len(sb("GET", "usuarios", params={"select": "id", "rol": "eq.estudiante", "limit": "20000"}))

    por_dia = {}
    for t, rows in data.items():
        c = Counter(local_date(r.get("creado_en")) for r in rows)
        por_dia[t] = [c.get(d, 0) for d in dias]

    out = {
        "area": user.get("area"),
        "tipos": tipos,
        "kpis": {"por_atender": por_atender, "para_hoy": para_hoy, "resueltos_mes": resueltos_mes,
                 "estudiantes": estudiantes, "total": sum(len(r) for r in data.values())},
        "dias": [d.isoformat() for d in dias],
        "por_dia": por_dia,
        "estados": {t: dict(Counter(r["estado"] for r in rows)) for t, rows in data.items()},
    }
    if "citas" in data:
        out["servicios"] = dict(Counter(r["servicio"] for r in data["citas"]).most_common())
    if "tutorias" in data:
        out["asignaturas"] = dict(Counter(r["asignatura"].strip()[:1].upper() + r["asignatura"].strip()[1:] for r in data["tutorias"]).most_common(6))
    if "beneficios" in data:
        out["beneficios"] = dict(Counter(r["beneficio"] for r in data["beneficios"]).most_common())
    return jsonify(out)


@app.route("/api/admin/solicitudes/<tipo>/<item_id>/estado", methods=["POST"])
def admin_cambiar_estado(tipo, item_id):
    user = require_admin()
    valid_item(tipo, item_id)
    if tipo not in admin_tipos(user):
        raise ApiError(403, "Tu área no gestiona ese tipo de solicitud.")
    data = body_json()
    nuevo = str(data.get("estado") or "")
    observacion = text(data, "observacion", "la observación", required=False, max_len=500)
    rows = sb("GET", TABLAS[tipo], params={"select": "id,estado", "id": f"eq.{item_id}"})
    if not rows:
        raise ApiError(404, "Solicitud no encontrada.")
    actual = rows[0]["estado"]
    if nuevo not in TRANSICIONES[tipo].get(actual, []):
        raise ApiError(409, f"Una solicitud en estado «{actual}» no puede pasar a «{nuevo}».")
    if nuevo in REQUIERE_OBSERVACION and not observacion:
        raise ApiError(400, "Escribe una observación para el estudiante explicando el motivo.")
    changes = {"estado": nuevo, "actualizado_en": now_iso()}
    if observacion:
        changes["observacion"] = observacion
    updated = sb("PATCH", TABLAS[tipo], body=changes, prefer="return=representation",
                 params={"id": f"eq.{item_id}", "estado": f"eq.{actual}"})
    if not updated:
        raise ApiError(409, "Otra persona cambió esta solicitud. Recarga la lista.")
    return jsonify({"item": attach_students(updated)[0]})


# ---------------- Conecta AI ----------------
def student_context(uid):
    """Resumen de las solicitudes del estudiante para que la IA pueda responder sobre ellas."""
    hoy = datetime.now(BOGOTA).date().isoformat()
    try:
        citas = sb("GET", "citas_salud", timeout=5, params={
            "select": "servicio,fecha,hora,estado,observacion", "usuario_id": f"eq.{uid}",
            "fecha": f"gte.{hoy}", "estado": "neq.cancelada", "order": "fecha,hora", "limit": "10"})
        tuts = sb("GET", "tutorias", timeout=5, params={
            "select": "tipo,asignatura,modalidad,fecha,hora,estado,observacion", "usuario_id": f"eq.{uid}",
            "fecha": f"gte.{hoy}", "estado": "neq.cancelada", "order": "fecha,hora", "limit": "10"})
        bens = sb("GET", "solicitudes_beneficio", timeout=5, params={
            "select": "beneficio,estado,creado_en,observacion", "usuario_id": f"eq.{uid}",
            "order": "creado_en.desc", "limit": "5"})
    except ApiError:
        return ""
    obs = lambda r: f" — respuesta de la UTS: {r['observacion']}" if r.get("observacion") else ""
    lines = [f"\n\nDATOS DEL ESTUDIANTE EN CONECTAUTS (hoy es {hoy}; úsalos si pregunta por sus citas o solicitudes):"]
    lines += [f"- Cita de {c['servicio']}: {c['fecha']} {c['hora'][:5]} ({c['estado']}){obs(c)}" for c in citas] or ["- Sin citas de salud próximas."]
    lines += [f"- {t['tipo']} de {t['asignatura']} ({t['modalidad']}): {t['fecha']} {t['hora'][:5]} ({t['estado']}){obs(t)}" for t in tuts] or ["- Sin tutorías próximas."]
    lines += [f"- Solicitud de {b['beneficio']}: {b['estado']} (radicada el {local_date(b['creado_en'])}){obs(b)}" for b in bens] or ["- Sin solicitudes de beneficios."]
    lines.append("Para crear, ver o cancelar solicitudes, el estudiante usa los botones de la plataforma y la sección Mis solicitudes.")
    return "\n".join(lines)


def admin_context(user):
    areas = {"todas": "todas las áreas", "salud": "Salud y Bienestar (citas)", "academico": "Desarrollo Académico (tutorías)",
             "beneficios": "Apoyo Socioeconómico (beneficios)"}
    return (f"\n\nEL USUARIO ES PERSONAL ADMINISTRATIVO ({user['nombre']}, área: {areas.get(user.get('area'), '')}). "
            "No le pidas agendar ni aplicar: gestiona solicitudes en el Panel administrativo, donde confirma, atiende, "
            "aprueba o rechaza, y puede dejar una observación que el estudiante verá. Ayúdale con dudas de gestión y de la UTS.")


def log_chat(uid, sesion, seccion, pregunta, respuesta):
    if not DB_ENABLED or not sesion:
        return

    def worker():
        try:
            sb("POST", "chat_mensajes", timeout=8, body=[
                {"usuario_id": uid, "sesion": sesion, "rol": "user", "contenido": pregunta[:4000], "seccion": seccion},
                {"usuario_id": uid, "sesion": sesion, "rol": "assistant", "contenido": respuesta[:8000], "seccion": seccion},
            ])
        except ApiError:
            pass

    threading.Thread(target=worker, daemon=True).start()


@app.route("/api/chat", methods=["POST"])
def chat():
    if not API_KEY:
        raise ApiError(503, "El servidor no tiene configurada OPENROUTER_API_KEY.")
    check_rate("chat", RATE_LIMIT)

    data = request.get_json(silent=True) or {}
    raw = data.get("messages") if isinstance(data.get("messages"), list) else []
    messages = [
        {"role": m["role"], "content": m["content"][:16000]}
        for m in raw
        if isinstance(m, dict)
        and m.get("role") in ("system", "user", "assistant")
        and isinstance(m.get("content"), str)
    ][-20:]
    if not any(m["role"] == "user" for m in messages):
        raise ApiError(400, "No hay mensajes de usuario.")

    uid = session.get("uid")
    user = session.get("user") or {}
    if uid and DB_ENABLED and messages[0]["role"] == "system":
        messages[0]["content"] += admin_context(user) if user.get("rol") == "admin" else student_context(uid)

    try:
        temperature = min(max(float(data.get("temperature", 0.3)), 0.0), 1.0)
    except (TypeError, ValueError):
        temperature = 0.3

    try:
        upstream = requests.post(
            UPSTREAM_URL,
            headers={"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json", "X-Title": "ConectaUTS"},
            json={"model": MODEL, "temperature": temperature, "max_tokens": MAX_TOKENS, "messages": messages},
            timeout=40,
        )
    except requests.RequestException as exc:
        app.logger.error("Error con OpenRouter: %s", exc)
        raise ApiError(502, "No se pudo conectar con OpenRouter.")

    if upstream.ok:
        try:
            answer = upstream.json()["choices"][0]["message"]["content"]
            question = next(m["content"] for m in reversed(messages) if m["role"] == "user")
            if isinstance(answer, str) and answer.strip():
                log_chat(uid, str(data.get("session_id") or "")[:64], str(data.get("section") or "")[:40],
                         question, answer.strip())
        except (ValueError, KeyError, IndexError, TypeError, StopIteration):
            pass

    return app.response_class(upstream.content, status=upstream.status_code, mimetype="application/json")


if __name__ == "__main__":
    print(f"ConectaUTS en el puerto 5000 · IA: {'sí' if API_KEY else 'no'} · Supabase: {'sí' if DB_ENABLED else 'no'}")
    app.run(host="0.0.0.0", port=5000, threaded=True)
