"use strict";

/* ==========================================================================
   ConectaUTS – lógica de la página
   1. Utilidades y llamadas al servidor (/api/...)
   2. Cuenta: registro, inicio de sesión y acceso rápido administrativo
   3. Navegación y vistas de cada sección (datos de knowledge.js)
   4. Formularios: cita, tutoría y beneficio
   5. Mis solicitudes y resumen del estudiante
   6. Panel administrativo (indicadores, gráficos y gestión)
   7. Chat Conecta AI (panel desplegable)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const KB = UTS_KB;
    const CHAT = { url: "/api/chat", temperature: 0.3, timeoutMs: 45000, historyLimit: 16 };
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

    const state = {
        section: "",          // se define en el arranque con goTo()
        user: null,
        solicitudes: null,
        pendingForm: null,
        history: [],
        busy: false,
        chatSession: newId(),
        admin: { tipo: null, estado: "", q: "", resumen: null, transiciones: {} },
        charts: []
    };

    // Secciones que no están en la base de conocimiento.
    KB.secciones.solicitudes = {
        titulo: "Mis solicitudes",
        icono: "fa-clipboard-list",
        sugerencias: ["¿Cuándo es mi próxima cita?", "¿En qué estado está mi solicitud de beneficio?", "¿Cómo cancelo una tutoría?", "¿Qué debo llevar a mi cita médica?"]
    };
    KB.secciones.admin = {
        titulo: "Panel administrativo",
        icono: "fa-chart-pie",
        sugerencias: ["Redacta una observación amable para reprogramar una cita", "¿Qué requisitos tiene la beca por excelencia?", "¿Qué servicios ofrece Bienestar?", "¿Cómo explico la matrícula gratuita a un estudiante?"]
    };

    /* ======================================================================
       1. UTILIDADES
       ====================================================================== */
    function newId() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); // solo existe en HTTPS
        return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
    }

    // ---------- Animaciones ----------
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const CLOSE_MS = reduceMotion ? 0 : 180;

    // Da a cada tarjeta un índice para que entren una tras otra.
    function stagger(root, sel = ".facts li, .service-card, .info-tile, .req-card, .kpi, .chart-card, .sum-card, .route-row") {
        if (!root) return;
        const groups = new Map();
        root.querySelectorAll(sel).forEach((el) => {
            const parent = el.parentElement;
            const i = groups.get(parent) || 0;
            el.style.setProperty("--i", Math.min(i, 10));
            groups.set(parent, i + 1);
        });
    }

    // Reinicia la animación de entrada de una vista.
    function enter(el) {
        if (reduceMotion || !el) return;
        el.classList.remove("view-enter");
        void el.offsetWidth;
        el.classList.add("view-enter");
    }

    // Cuenta de un número a otro (indicadores del panel).
    function countUp(el, to) {
        const from = Number(el.dataset.v || 0);
        el.dataset.v = to;
        if (reduceMotion || from === to) { el.textContent = to.toLocaleString("es-CO"); return; }
        const start = performance.now(), dur = 650;
        const step = (now) => {
            const t = Math.min((now - start) / dur, 1), e = 1 - Math.pow(1 - t, 3);
            el.textContent = Math.round(from + (to - from) * e).toLocaleString("es-CO");
            if (t < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    const skeleton = (n, cls = "") => `<div class="skeleton-row ${cls}">${'<div class="skeleton"></div>'.repeat(n)}</div>`;

    const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const isAdmin = () => state.user?.rol === "admin";
    const isStudent = () => Boolean(state.user) && !isAdmin();

    // Markdown mínimo y seguro para las respuestas de la IA: negritas, listas y enlaces.
    function renderRich(text) {
        let html = "", inList = false;
        for (const raw of escapeHtml(text).split("\n")) {
            const line = raw.trim();
            const item = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+[.)]\s+(.*)$/);
            if (item) {
                if (!inList) { html += "<ul>"; inList = true; }
                html += `<li>${item[1]}</li>`;
                continue;
            }
            if (inList) { html += "</ul>"; inList = false; }
            if (line) html += `<p>${line.replace(/^#+\s*/, "")}</p>`;
        }
        if (inList) html += "</ul>";
        return html
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/(https?:\/\/[^\s<)]+[^\s<).,;])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    }

    let toastTimer;
    function toast(msg) {
        const el = $("#toast");
        el.textContent = msg;
        el.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
    }

    function setLoading(btn, loading, label) {
        if (loading) { btn.dataset.label = btn.textContent; btn.textContent = label; }
        else if (btn.dataset.label) btn.textContent = btn.dataset.label;
        btn.disabled = loading;
    }

    async function api(path, { method = "GET", body } = {}) {
        let res;
        try {
            res = await fetch(path, {
                method,
                credentials: "same-origin",
                headers: body ? { "Content-Type": "application/json" } : {},
                body: body ? JSON.stringify(body) : undefined
            });
        } catch {
            throw Object.assign(new Error("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo."), { status: 0 });
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data?.error?.message || `El servidor respondió con un error (${res.status}).`);
            err.status = res.status;
            if (res.status === 401 && state.user && !path.startsWith("/api/auth/")) setUser(null);
            throw err;
        }
        return data;
    }

    // Fechas y horas en formato colombiano.
    const fmtHora = (h) => {
        const [hh, mm] = String(h || "00:00").slice(0, 5).split(":").map(Number);
        return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${hh < 12 ? "a. m." : "p. m."}`;
    };
    const toDate = (f) => (String(f).length > 10 ? new Date(f) : new Date(`${f}T12:00:00`));
    const fmtFecha = (f) => (f ? toDate(f).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" }) : "");
    const fmtCorta = (f) => (f ? toDate(f).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) : "");
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

    // Ventanas (modales): se abren quitando "hidden" y se cierran con X, Cancelar, Esc o clic afuera.
    const openModal = (id) => {
        const el = $(`#${id}`);
        clearTimeout(el._closeTimer);
        el.classList.remove("closing");
        el.hidden = false;
    };
    const closeModal = (el) => {
        if (el.hidden) return;
        if (el.id === "login-modal") state.pendingForm = null;
        el.classList.add("closing");
        el._closeTimer = setTimeout(() => { el.hidden = true; el.classList.remove("closing"); }, CLOSE_MS);
    };
    $$(".overlay").forEach((ov) => {
        ov.addEventListener("click", (e) => {
            if (e.target === ov || e.target.closest("[data-close]")) closeModal(ov);
        });
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const open = $$(".overlay").filter((o) => !o.hidden && !o.classList.contains("closing"));
        if (open.length) open.forEach(closeModal);
        else if (!$("#chat-panel").hidden) toggleChat(false);
    });

    /* ======================================================================
       2. CUENTA
       ====================================================================== */
    let authMode = "login";
    const AREAS = { todas: "Todas las áreas", salud: "Salud y Bienestar", academico: "Desarrollo Académico", beneficios: "Apoyo Socioeconómico" };
    const firstName = (u) => (isAdminUser(u) ? u.nombre : (u?.nombre || "").trim().split(/\s+/)[0]) || "uteísta";
    function isAdminUser(u) { return u?.rol === "admin"; }

    function setUser(user) {
        state.user = user;
        state.solicitudes = null;
        const admin = isAdminUser(user);
        $("#btn-show-login").hidden = Boolean(user);
        $("#user-profile-btn").hidden = !user;
        $("#role-pill").hidden = !admin;
        $(".nav-admin").hidden = !admin;
        $(".nav-student").hidden = admin;
        $("#hero-greeting").textContent = `Hola, ${user ? firstName(user) : "uteísta"}`;
        if (user) {
            $("#display-name").textContent = user.nombre;
            $("#display-career").textContent = admin ? AREAS[user.area] || "Administrativo" : user.programa || "Estudiante UTS";
            $("#user-initial").textContent = user.nombre.charAt(0).toUpperCase();
            $("#account-box").innerHTML = `<strong>${escapeHtml(user.nombre)}</strong>
                <span>${escapeHtml(user.correo)}</span>
                <span>${escapeHtml(admin ? `Personal administrativo · ${AREAS[user.area] || ""}` : user.programa || "Programa no registrado")}</span>`;
            $("#btn-my-requests").innerHTML = admin
                ? '<i class="fa-solid fa-chart-pie"></i> Ir al panel administrativo'
                : '<i class="fa-solid fa-clipboard-list"></i> Ver mis solicitudes';
        }
        renderSummary();
        if (["solicitudes", "admin"].includes(state.section)) goTo(state.section); // goTo redirige según el rol
    }

    function setAuthMode(mode) {
        authMode = mode;
        const reg = mode === "registro";
        $$(".auth-tab").forEach((t) => {
            t.classList.toggle("active", t.dataset.mode === mode);
            t.setAttribute("aria-selected", t.dataset.mode === mode);
        });
        $$(".only-registro").forEach((el) => { el.hidden = !reg; });
        $$(".only-login").forEach((el) => { el.hidden = reg || !quickAccounts.length; });
        $("#login-title").textContent = reg ? "Crea tu cuenta" : "Inicia sesión";
        $("#login-sub").textContent = reg
            ? "Regístrate con tu correo institucional. La contraseña debe tener al menos 8 caracteres."
            : "Usa tu correo institucional para agendar citas, tutorías o aplicar a beneficios.";
        $("#btn-login").textContent = reg ? "Crear cuenta" : "Iniciar sesión";
        $("#login-pass").autocomplete = reg ? "new-password" : "current-password";
        $("#login-error").textContent = "";
        $$(".quick-btn").forEach((b) => b.classList.remove("active"));
    }

    function openLogin(mode = "login") {
        setAuthMode(mode);
        openModal("login-modal");
        (mode === "registro" ? $("#reg-nombre") : $("#login-email")).focus();
    }

    // Acceso rápido: botones con las cuentas administrativas (la contraseña se escribe).
    let quickAccounts = [];
    const AREA_ICON = { todas: "fa-user-shield", salud: "fa-heart-pulse", academico: "fa-graduation-cap", beneficios: "fa-hand-holding-dollar" };
    api("/api/auth/accesos").then((d) => {
        quickAccounts = d.cuentas || [];
        $("#quick-list").innerHTML = quickAccounts.map((c) => `
            <button type="button" class="quick-btn" data-email="${escapeHtml(c.correo)}">
                <i class="fa-solid ${AREA_ICON[c.area] || "fa-user-shield"}"></i>
                <span><strong>${escapeHtml(c.nombre)}</strong><small>${escapeHtml(c.correo)}</small></span>
            </button>`).join("");
        $$(".quick-btn").forEach((b) => b.addEventListener("click", () => {
            setAuthMode("login");
            b.classList.add("active");
            $("#login-email").value = b.dataset.email;
            $("#login-pass").value = "";
            $("#login-pass").focus();
        }));
        setAuthMode(authMode);
    }).catch(() => { /* sin acceso rápido */ });

    $$(".auth-tab").forEach((t) => t.addEventListener("click", () => setAuthMode(t.dataset.mode)));
    $("#btn-show-login").addEventListener("click", () => openLogin());
    $("#user-profile-btn").addEventListener("click", () => openModal("account-modal"));
    $("#btn-my-requests").addEventListener("click", () => { closeModal($("#account-modal")); goTo(isAdmin() ? "admin" : "solicitudes"); });

    // Lista de programas para autocompletar.
    $("#programas-list").innerHTML = [...KB.oferta.ciclos.flatMap((c) => [c.tecnologia, c.profesional]), ...KB.oferta.otros]
        .map((p) => `<option value="${escapeHtml(p.replace(/\s*\(.*\)$/, ""))}"></option>`).join("");

    $("#login-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const errorEl = $("#login-error");
        const correo = $("#login-email").value.trim().toLowerCase();
        const password = $("#login-pass").value;
        const body = { correo, password };
        errorEl.textContent = "";

        if (!/^[^\s@]+@(correo\.)?uts\.edu\.co$/.test(correo)) { errorEl.textContent = "Usa tu correo institucional (@correo.uts.edu.co)."; return; }
        if (!password) { errorEl.textContent = "Escribe tu contraseña."; return; }
        if (authMode === "registro") {
            body.nombre = $("#reg-nombre").value.trim();
            body.programa = $("#reg-programa").value.trim();
            if (body.nombre.length < 2) { errorEl.textContent = "Escribe tu nombre completo."; return; }
            if (password.length < 8) { errorEl.textContent = "La contraseña debe tener al menos 8 caracteres."; return; }
        }

        const btn = $("#btn-login");
        setLoading(btn, true, authMode === "registro" ? "Creando cuenta..." : "Iniciando sesión...");
        try {
            const data = await api(`/api/auth/${authMode}`, { method: "POST", body });
            const pending = state.pendingForm;
            setUser(data.user);
            $("#login-pass").value = "";
            closeModal($("#login-modal"));
            toast(authMode === "registro" ? `Cuenta creada. Hola, ${firstName(data.user)}` : `Sesión iniciada como ${firstName(data.user)}`);
            if (isAdminUser(data.user)) goTo("admin");
            else if (pending) openForm(pending);
        } catch (err) {
            errorEl.textContent = err.message;
        } finally {
            setLoading(btn, false);
        }
    });

    $("#btn-logout").addEventListener("click", async () => {
        try { await api("/api/auth/logout", { method: "POST" }); } catch { /* se cierra igual en la interfaz */ }
        setUser(null);
        closeModal($("#account-modal"));
        goTo("inicio");
        toast("Sesión cerrada");
    });

    /* ======================================================================
       3. NAVEGACIÓN Y VISTAS
       ====================================================================== */
    const ICONS = [
        ["medicina", "fa-user-doctor"], ["odonto", "fa-tooth"], ["psicolog", "fa-brain"], ["fisio", "fa-person-walking"],
        ["urgencia", "fa-truck-medical"], ["lactante", "fa-baby"], ["deporte", "fa-futbol"], ["inclusi", "fa-universal-access"],
        ["tutor", "fa-chalkboard-user"], ["monitor", "fa-people-group"], ["psicopedag", "fa-lightbulb"], ["acogida", "fa-door-open"],
        ["vulnerable", "fa-hand-holding-heart"], ["gratuidad", "fa-graduation-cap"], ["beca", "fa-award"], ["auxiliatura", "fa-briefcase"],
        ["convenio", "fa-handshake"], ["icetex", "fa-building-columns"], ["sede principal", "fa-building"], ["campus", "fa-map"],
        ["laboratorio", "fa-flask"], ["consultorio", "fa-stethoscope"], ["desarrollo acad", "fa-book-open-reader"], ["admisiones", "fa-id-card"]
    ];
    const iconFor = (name) => (ICONS.find(([k]) => name.toLowerCase().includes(k)) || [0, "fa-circle-info"])[1];

    const tiles = (items) => `<div class="info-tiles">${items.map((x) => `
        <article class="info-tile"><span class="tile-icon"><i class="fa-solid ${iconFor(x.nombre)}"></i></span>
        <div><h4>${escapeHtml(x.nombre)}</h4><p>${escapeHtml(x.detalle)}</p></div></article>`).join("")}</div>`;

    const sectionHead = (key, s, desc) => `
        <button class="btn-back" data-open="inicio"><i class="fa-solid fa-arrow-left"></i> Inicio</button>
        <header class="section-banner tone-${key}">
            <div class="banner-text">
                <h1 class="section-title">${escapeHtml(s.titulo)}</h1>
                <p class="section-desc">${escapeHtml(desc)}</p>
            </div>
            <span class="banner-icon"><i class="fa-solid ${s.icono}"></i></span>
        </header>`;

    // Mapa esquemático de sedes (ubicación aproximada por coordenadas).
    function sedesMap() {
        const pts = [
            { n: "Barrancabermeja", lat: 7.065, lon: -73.85, dx: -12, anchor: "end" },
            { n: "Bucaramanga (sede principal)", lat: 7.12, lon: -73.12, dx: 0, dy: -18, anchor: "middle", main: true },
            { n: "Piedecuesta", lat: 6.99, lon: -73.05, dx: 14, anchor: "start" },
            { n: "Vélez", lat: 6.01, lon: -73.67, dx: 14, anchor: "start" }
        ].map((p) => ({ ...p, x: ((p.lon + 74.1) / 1.3) * 560 + 20, y: ((7.4 - p.lat) / 1.6) * 330 + 30 }));
        const main = pts[1];
        return `<figure class="map-card">
            <svg viewBox="0 0 600 380" role="img" aria-label="Mapa esquemático de las sedes de la UTS en Santander">
                <rect width="600" height="380" rx="16" fill="#EEF4EF"/>
                <path d="M70 0 C 90 70, 40 120, 80 180 S 60 300, 100 380" fill="none" stroke="#B9D3E8" stroke-width="10" stroke-linecap="round"/>
                <text x="64" y="250" class="map-river" transform="rotate(-80 64 250)">Río Magdalena</text>
                ${pts.filter((p) => !p.main).map((p) => `<line x1="${main.x}" y1="${main.y}" x2="${p.x}" y2="${p.y}" stroke="#9FC2AE" stroke-width="2" stroke-dasharray="6 6"/>`).join("")}
                ${pts.map((p, i) => `<g class="map-pin" style="--i:${i}">
                    <circle cx="${p.x}" cy="${p.y}" r="${p.main ? 14 : 10}" fill="${p.main ? "#0F5C40" : "#16875A"}" stroke="#fff" stroke-width="3"/>
                    ${p.main ? `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#C9D225"/>` : ""}
                    <text x="${p.x + (p.dx || 0)}" y="${p.y + (p.dy ?? 5)}" text-anchor="${p.anchor}" class="map-label${p.main ? " main" : ""}">${p.n}</text>
                </g>`).join("")}
                <text x="580" y="364" text-anchor="end" class="map-note">Ubicación aproximada · Santander, Colombia</text>
            </svg>
        </figure>`;
    }

    // Anillo con el porcentaje de estudiantes con matrícula gratuita.
    function gratuidadRing() {
        const C = 2 * Math.PI * 54, pct = 0.989;
        return `<div class="ring-card">
            <svg viewBox="0 0 140 140" role="img" aria-label="98,9 % del pregrado estudia con matrícula gratuita">
                <circle cx="70" cy="70" r="54" fill="none" stroke="#E7F0EA" stroke-width="16"/>
                <circle class="ring-arc" cx="70" cy="70" r="54" fill="none" stroke="#16875A" stroke-width="16" stroke-linecap="round"
                    stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pct)).toFixed(1)}"
                    style="--c:${C.toFixed(1)};--to:${(C * (1 - pct)).toFixed(1)}" transform="rotate(-90 70 70)"/>
                <text x="70" y="76" text-anchor="middle" class="ring-num">98,9 %</text>
            </svg>
            <div><h3>Matrícula gratuita</h3><p>En 2025-2, <strong>26.573 estudiantes</strong> de la UTS (98,9 % del pregrado) estudiaron sin pagar matrícula gracias a la política «Puedo Estudiar».</p></div>
        </div>`;
    }

    function ciclosRoute() {
        return `<div class="route-list">${KB.oferta.ciclos.map((c) => `
            <div class="route-row"><span class="route-chip">${escapeHtml(c.tecnologia)}</span>
            <i class="fa-solid fa-arrow-right-long"></i><span class="route-chip pro">${escapeHtml(c.profesional)}</span></div>`).join("")}</div>`;
    }

    function renderView(key) {
        const view = $("#view-section");
        const s = KB.secciones[key];
        destroyCharts();
        if (key === "solicitudes") return renderSolicitudes(view);
        if (key === "admin") return renderAdmin(view);

        let extra = "";
        if (key === "guia") extra = `<h3 class="sub-title">Nuestras sedes</h3>${sedesMap()}${tiles(KB.sedes.map((x) => ({ nombre: x.nombre, detalle: x.direccion })))}`;
        if (key === "academico") extra = `<h3 class="sub-title">Carreras por ciclos propedéuticos</h3>
            <p class="sub-desc">Primero cursas la tecnología y luego puedes continuar a la ingeniería o al programa profesional.</p>${ciclosRoute()}`;
        const lead = key === "beneficios" ? gratuidadRing() : "";
        const action = FORMS[key] ? `<button class="btn-primary" data-form="${key}">${escapeHtml(FORMS[key].titulo)}</button>` : "";

        view.innerHTML = `
            ${sectionHead(key, s, s.descripcion || "")}
            ${s.importante ? `<div class="notice" role="note"><i class="fa-solid fa-circle-exclamation"></i><p>${escapeHtml(s.importante)}</p></div>` : ""}
            ${lead}
            <h3 class="sub-title">Servicios</h3>
            ${tiles(s.servicios || [])}
            ${extra}
            <div class="how-to">
                <h3 class="sub-title">Cómo acceder</h3>
                <p>${escapeHtml(s.comoAcceder || "")}</p>
                <div class="how-to-actions">
                    ${isAdmin() ? "" : action}
                    <button class="btn-ghost" data-ask="${escapeHtml(s.sugerencias[0])}"><i class="fa-solid fa-robot"></i> Preguntar a Conecta AI</button>
                </div>
            </div>`;
        stagger(view);
    }

    function goTo(key) {
        if (!KB.secciones[key]) key = "inicio";
        if (key === "admin" && !isAdmin()) key = "inicio";
        if (key === "solicitudes" && isAdmin()) key = "admin";
        const changed = key !== state.section;
        state.section = key;
        $$(".nav-item").forEach((a) => a.classList.toggle("active", a.dataset.section === key));
        $("#view-inicio").hidden = key !== "inicio";
        $("#view-section").hidden = key === "inicio";
        if (key === "solicitudes") state.solicitudes = null; // siempre datos frescos de Supabase
        if (key !== "inicio") renderView(key);
        else { destroyCharts(); renderSummary(); }
        if (changed) {
            const main = $("#main-content");
            main.style.scrollBehavior = "auto";   // al cambiar de sección se vuelve arriba sin recorrido
            main.scrollTop = 0;
            main.style.scrollBehavior = "";
            const v = key === "inicio" ? $("#view-inicio") : $("#view-section");
            enter(v);
            stagger(v);
        }
        $("#ai-context-name").textContent = KB.secciones[key].titulo;
        renderSuggestions();
        if (location.hash !== `#${key}`) history.replaceState(null, "", `#${key}`);
    }

    $("#nav-menu").addEventListener("click", (e) => {
        const a = e.target.closest(".nav-item");
        if (!a) return;
        e.preventDefault();
        goTo(a.dataset.section);
    });
    $(".logo-area").addEventListener("click", (e) => { e.preventDefault(); goTo(isAdmin() ? "admin" : "inicio"); });
    window.addEventListener("hashchange", () => goTo(location.hash.slice(1)));

    // Botones dentro del contenido.
    $("#main-content").addEventListener("click", (e) => {
        const el = e.target.closest("[data-open], [data-form], [data-ask], [data-cancel], [data-act], [data-tab]");
        if (!el) return;
        if (el.dataset.cancel) return cancelRequest(el.dataset.cancel, el.dataset.id, el);
        if (el.dataset.act) return adminAction(el);
        if (el.dataset.tab) return setAdminTab(el.dataset.tab);
        if (el.dataset.form) return openForm(el.dataset.form);
        if (el.dataset.open) return goTo(el.dataset.open);
        if (el.dataset.ask) return askAI(el.dataset.ask);
    });

    // Buscador: filtra los servicios; Enter pregunta a la IA.
    const searchInput = $("#search-input");
    searchInput.addEventListener("input", () => {
        const q = searchInput.value.trim().toLowerCase();
        let visible = 0;
        $$("#services-list .service-card").forEach((card) => {
            const s = KB.secciones[card.dataset.section];
            const text = (card.textContent + " " + (s.servicios || []).map((x) => `${x.nombre} ${x.detalle}`).join(" ")).toLowerCase();
            card.hidden = Boolean(q) && !text.includes(q);
            if (!card.hidden) visible++;
        });
        $("#empty-search").hidden = visible > 0;
    });
    $("#search-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const q = searchInput.value.trim();
        if (q) askAI(q);
    });

    /* ======================================================================
       4. FORMULARIOS
       ====================================================================== */
    const HORAS = [];
    for (let h = 7; h <= 18; h++) ["00", "30"].forEach((m) => HORAS.push(`${String(h).padStart(2, "0")}:${m}`));

    const FORMS = {
        salud: {
            titulo: "Agendar cita",
            desc: "Bienestar Institucional atiende de lunes a sábado, de 7:00 a. m. a 6:30 p. m. La consulta es gratuita.",
            endpoint: "/api/citas",
            ok: "Cita agendada",
            fields: [
                { name: "servicio", label: "Servicio", type: "select", options: ["Medicina general", "Odontología", "Psicología", "Fisioterapia", "Enfermería"] },
                { name: "fecha", label: "Fecha", type: "date", half: true },
                { name: "hora", label: "Hora", type: "select", options: HORAS, format: fmtHora, half: true },
                { name: "motivo", label: "Motivo de la consulta", type: "textarea", optional: true, max: 500, placeholder: "Cuéntanos brevemente qué necesitas" }
            ]
        },
        academico: {
            titulo: "Agendar tutoría",
            desc: "Las tutorías son con un docente; las monitorías, con un estudiante destacado. Ambas son gratuitas.",
            endpoint: "/api/tutorias",
            ok: "Tutoría agendada",
            fields: [
                { name: "tipo", label: "Tipo de acompañamiento", type: "select", options: ["Tutoría con docente", "Monitoría con par"] },
                { name: "asignatura", label: "Asignatura", type: "text", max: 120, placeholder: "Ej. Cálculo diferencial" },
                { name: "modalidad", label: "Modalidad", type: "select", options: ["Presencial", "Virtual"] },
                { name: "fecha", label: "Fecha", type: "date", half: true },
                { name: "hora", label: "Hora", type: "select", options: HORAS, format: fmtHora, half: true },
                { name: "tema", label: "¿Qué tema te cuesta?", type: "textarea", optional: true, max: 500, placeholder: "Ej. Límites y derivadas" }
            ]
        },
        beneficios: {
            titulo: "Aplicar a subsidio",
            desc: "Tu solicitud queda radicada y Bienestar te informará el resultado. La UTS nunca cobra por tramitar becas.",
            endpoint: "/api/beneficios",
            ok: "Solicitud radicada",
            fields: [
                { name: "beneficio", label: "Beneficio", type: "select", options: ["Matrícula gratuita (Puedo Estudiar)", "Beca por excelencia académica", "Auxiliatura", "Convenio con alcaldía o Gobernación", "Apoyo socioeconómico"] },
                { name: "programa", label: "Programa académico", type: "text", list: "programas-list", max: 160, prefill: "programa" },
                { name: "semestre", label: "Semestre", type: "select", options: Array.from({ length: 12 }, (_, i) => String(i + 1)), half: true },
                { name: "estrato", label: "Estrato", type: "select", options: ["1", "2", "3", "4", "5", "6"], half: true },
                { name: "motivo", label: "¿Por qué necesitas este apoyo?", type: "textarea", min: 10, max: 1000, placeholder: "Describe tu situación (mínimo 10 caracteres)" }
            ]
        }
    };
    let currentForm = null;

    function fieldHtml(f) {
        const id = `rq-${f.name}`;
        const label = `<span>${escapeHtml(f.label)}${f.optional ? " <em>(opcional)</em>" : ""}</span>`;
        let control;
        if (f.type === "select") {
            control = `<select id="${id}"><option value="">Selecciona</option>${f.options.map((o) =>
                `<option value="${escapeHtml(o)}">${escapeHtml(f.format ? f.format(o) : o)}</option>`).join("")}</select>`;
        } else if (f.type === "textarea") {
            control = `<textarea id="${id}" rows="3" maxlength="${f.max}" placeholder="${escapeHtml(f.placeholder || "")}"></textarea>`;
        } else if (f.type === "date") {
            const max = new Date(); max.setDate(max.getDate() + 60);
            control = `<input type="date" id="${id}" min="${isoDate(new Date())}" max="${isoDate(max)}">`;
        } else {
            control = `<input type="text" id="${id}" maxlength="${f.max}" ${f.list ? `list="${f.list}"` : ""} placeholder="${escapeHtml(f.placeholder || "")}">`;
        }
        return `<label class="field${f.half ? " half" : ""}">${label}${control}</label>`;
    }

    function openForm(key) {
        const def = FORMS[key];
        if (!def) return;
        if (isAdmin()) { toast("Las cuentas administrativas gestionan solicitudes desde el Panel administrativo."); return; }
        if (!state.user) {               // primero hay que iniciar sesión
            state.pendingForm = key;
            openLogin();
            return;
        }
        currentForm = key;
        $("#request-title").textContent = def.titulo;
        $("#request-desc").textContent = def.desc;
        $("#request-fields").innerHTML = def.fields.map(fieldHtml).join("");
        $("#request-error").textContent = "";
        $("#submit-request").textContent = def.titulo;
        def.fields.filter((f) => f.prefill && state.user[f.prefill]).forEach((f) => { $(`#rq-${f.name}`).value = state.user[f.prefill]; });
        openModal("request-modal");
        $("#request-fields select, #request-fields input").focus();
    }

    $("#request-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const def = FORMS[currentForm];
        const errorEl = $("#request-error");
        const body = {};
        for (const f of def.fields) {
            const el = $(`#rq-${f.name}`);
            const value = el.value.trim();
            let msg = "";
            if (!value && !f.optional) msg = `Completa el campo "${f.label}".`;
            else if (f.min && value.length < f.min) msg = `"${f.label}" debe tener al menos ${f.min} caracteres.`;
            else if (f.type === "date" && new Date(`${value}T12:00:00`).getDay() === 0) msg = "No hay atención los domingos. Elige otro día.";
            if (msg) { errorEl.textContent = msg; el.focus(); return; }
            body[f.name] = value;
        }
        errorEl.textContent = "";
        const btn = $("#submit-request");
        setLoading(btn, true, "Enviando...");
        try {
            await api(def.endpoint, { method: "POST", body });
            closeModal($("#request-modal"));
            toast(def.ok);
            goTo("solicitudes");
        } catch (err) {
            errorEl.textContent = err.message;
            if (err.status === 401) { closeModal($("#request-modal")); state.pendingForm = currentForm; openLogin(); }
        } finally {
            setLoading(btn, false);
        }
    });

    /* ======================================================================
       5. MIS SOLICITUDES Y RESUMEN DEL ESTUDIANTE
       ====================================================================== */
    const ESTADOS = {
        pendiente: "Pendiente", confirmada: "Confirmada", atendida: "Atendida", cancelada: "Cancelada",
        radicada: "Radicada", "en revisión": "En revisión", aprobada: "Aprobada", rechazada: "Rechazada"
    };
    const CANCELABLES = ["pendiente", "confirmada", "radicada", "en revisión"];
    const PASOS = { citas: ["pendiente", "confirmada", "atendida"], tutorias: ["pendiente", "confirmada", "atendida"], beneficios: ["radicada", "en revisión", "aprobada"] };
    const badge = (estado) => `<span class="badge badge-${escapeHtml(estado.replace(" ", "-"))}">${escapeHtml(ESTADOS[estado] || estado)}</span>`;

    function detailOf(tipo, it) {
        return {
            citas: [it.servicio, `${fmtFecha(it.fecha)} · ${fmtHora(it.hora)}${it.motivo ? ` · ${it.motivo}` : ""}`],
            tutorias: [it.asignatura, `${it.tipo} · ${it.modalidad} · ${fmtFecha(it.fecha)} · ${fmtHora(it.hora)}`],
            beneficios: [it.beneficio, `${it.programa} · semestre ${it.semestre} · estrato ${it.estrato} · radicada el ${fmtFecha(it.creado_en)}`]
        }[tipo];
    }

    // Línea de progreso: muestra en qué paso va la solicitud.
    function stepper(tipo, estado) {
        const pasos = PASOS[tipo];
        if (["cancelada", "rechazada"].includes(estado)) return `<div class="stepper ended">${badge(estado)}</div>`;
        const idx = pasos.indexOf(estado);
        return `<ol class="stepper" aria-label="Progreso: ${escapeHtml(ESTADOS[estado] || estado)}">${pasos.map((p, i) =>
            `<li class="${i <= idx ? "done" : ""}${i === idx ? " current" : ""}" style="--s:${i}"><span></span>${ESTADOS[p]}</li>`).join("")}</ol>`;
    }

    function requestRow(tipo, it) {
        const [titulo, detalle] = detailOf(tipo, it);
        const cancel = CANCELABLES.includes(it.estado)
            ? `<button class="btn-link danger" data-cancel="${tipo}" data-id="${escapeHtml(it.id)}">Cancelar</button>` : "";
        return `<li class="req-card${it.estado === "cancelada" ? " is-cancelled" : ""}">
            <div class="req-top"><div class="req-main"><strong>${escapeHtml(titulo)}</strong><span>${escapeHtml(detalle)}</span></div>${cancel}</div>
            ${stepper(tipo, it.estado)}
            ${it.observacion ? `<p class="req-note"><i class="fa-solid fa-comment-dots"></i> <strong>Respuesta de la UTS:</strong> ${escapeHtml(it.observacion)}</p>` : ""}
        </li>`;
    }

    const GROUPS = [["citas", "Citas de salud", "salud", "fa-heart-pulse"], ["tutorias", "Tutorías y monitorías", "academico", "fa-graduation-cap"], ["beneficios", "Solicitudes de beneficios", "beneficios", "fa-hand-holding-dollar"]];

    function requestGroup(tipo, titulo, items, formKey, icon) {
        const body = items.length
            ? `<ul class="req-list">${items.map((it) => requestRow(tipo, it)).join("")}</ul>`
            : `<div class="req-empty"><p>Aún no tienes ${titulo.toLowerCase()}.</p><button class="btn-action" data-form="${formKey}">${FORMS[formKey].titulo}</button></div>`;
        return `<h3 class="sub-title"><i class="fa-solid ${icon} sub-icon tone-${formKey}"></i> ${titulo}</h3>${body}`;
    }

    async function loadSolicitudes() {
        if (!state.solicitudes) state.solicitudes = await api("/api/solicitudes");
        return state.solicitudes;
    }

    async function renderSolicitudes(view) {
        const head = sectionHead("solicitudes", KB.secciones.solicitudes, "Tus citas, tutorías y solicitudes de beneficios. Aquí ves en qué paso va cada una y la respuesta de la UTS.");
        if (!state.user) {
            view.innerHTML = `${head}<div class="req-empty big"><p>Inicia sesión para ver y gestionar tus solicitudes.</p>
                <button class="btn-primary" id="sol-login">Iniciar sesión</button></div>`;
            $("#sol-login").addEventListener("click", () => openLogin());
            return;
        }
        view.innerHTML = `${head}${skeleton(3)}`;
        let d;
        try { d = await loadSolicitudes(); }
        catch (err) {
            if (state.section !== "solicitudes") return;
            view.innerHTML = `${head}<div class="notice" role="alert"><i class="fa-solid fa-circle-exclamation"></i><p>${escapeHtml(err.message)}</p></div>
                <button class="btn-ghost" data-open="solicitudes">Volver a intentar</button>`;
            return;
        }
        if (state.section !== "solicitudes") return;
        view.innerHTML = head + GROUPS.map(([t, titulo, f, icon]) => requestGroup(t, titulo, d[t], f, icon)).join("");
        stagger(view);
    }

    async function cancelRequest(tipo, id, btn) {
        if (!confirm("¿Quieres cancelar esta solicitud? Esta acción no se puede deshacer.")) return;
        btn.disabled = true;
        try {
            await api(`/api/solicitudes/${tipo}/${id}/cancelar`, { method: "POST" });
            toast("Solicitud cancelada");
            state.solicitudes = null;
            renderView("solicitudes");
        } catch (err) {
            btn.disabled = false;
            toast(err.message);
        }
    }

    // Resumen del estudiante en el inicio: próxima cita, solicitudes abiertas y respuestas.
    async function renderSummary() {
        const box = $("#my-summary");
        if (!isStudent()) { box.hidden = true; return; }
        let d;
        try { d = await loadSolicitudes(); } catch { box.hidden = true; return; }
        if (!isStudent()) return;
        const hoy = isoDate(new Date());
        const proximas = [...d.citas.map((x) => ({ ...x, t: "citas" })), ...d.tutorias.map((x) => ({ ...x, t: "tutorias" }))]
            .filter((x) => x.fecha >= hoy && ["pendiente", "confirmada"].includes(x.estado))
            .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
        const abiertas = [...d.citas, ...d.tutorias].filter((x) => ["pendiente", "confirmada"].includes(x.estado)).length
            + d.beneficios.filter((x) => ["radicada", "en revisión"].includes(x.estado)).length;
        const aprobadas = d.beneficios.filter((x) => x.estado === "aprobada").length;
        const p = proximas[0];
        box.innerHTML = `
            <article class="sum-card main">
                <span class="sum-icon"><i class="fa-solid fa-calendar-check"></i></span>
                <div><p class="sum-label">Tu próxima cita</p>
                ${p ? `<p class="sum-value">${escapeHtml(p.t === "citas" ? p.servicio : `${p.tipo}: ${p.asignatura}`)}</p>
                       <p class="sum-sub">${escapeHtml(cap(fmtFecha(p.fecha)))} · ${fmtHora(p.hora)} · ${escapeHtml(ESTADOS[p.estado])}</p>`
                    : `<p class="sum-value">No tienes citas próximas</p><p class="sum-sub">Agenda una cita o una tutoría cuando la necesites.</p>`}
                </div>
            </article>
            <article class="sum-card"><span class="sum-num">${abiertas}</span><p class="sum-label">Solicitudes en curso</p></article>
            <article class="sum-card"><span class="sum-num">${aprobadas}</span><p class="sum-label">Beneficios aprobados</p></article>
            <button class="sum-link" data-open="solicitudes">Ver mis solicitudes <i class="fa-solid fa-arrow-right"></i></button>`;
        box.hidden = false;
        stagger(box);
    }

    /* ======================================================================
       6. PANEL ADMINISTRATIVO
       ====================================================================== */
    const TIPOS = {
        citas: { nombre: "Citas de salud", corto: "Citas", color: "#178A5A", icon: "fa-heart-pulse" },
        tutorias: { nombre: "Tutorías", corto: "Tutorías", color: "#3A6FC4", icon: "fa-graduation-cap" },
        beneficios: { nombre: "Beneficios", corto: "Beneficios", color: "#C9800F", icon: "fa-hand-holding-dollar" }
    };
    const ACCIONES = {
        confirmada: { label: "Confirmar", cls: "ok", icon: "fa-check" },
        atendida: { label: "Marcar atendida", cls: "ok", icon: "fa-user-check" },
        "en revisión": { label: "Pasar a revisión", cls: "neutral", icon: "fa-magnifying-glass" },
        aprobada: { label: "Aprobar", cls: "ok", icon: "fa-circle-check" },
        rechazada: { label: "Rechazar", cls: "bad", icon: "fa-circle-xmark" },
        cancelada: { label: "Cancelar", cls: "bad", icon: "fa-ban" }
    };
    const ESTADOS_TIPO = { citas: ["pendiente", "confirmada", "atendida", "cancelada"], tutorias: ["pendiente", "confirmada", "atendida", "cancelada"], beneficios: ["radicada", "en revisión", "aprobada", "rechazada", "cancelada"] };

    function destroyCharts() {
        state.charts.forEach((c) => c.destroy());
        state.charts = [];
    }

    const dataTable = (headers, rows) => `<details class="chart-table"><summary>Ver datos en tabla</summary>
        <table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></details>`;

    function chartCard(id, title, sub, table, wide) {
        return `<article class="chart-card${wide ? " wide" : ""}"><h3>${escapeHtml(title)}</h3><p class="chart-sub">${escapeHtml(sub)}</p>
            <div class="chart-box${wide ? " tall" : ""}"><canvas id="${id}" role="img" aria-label="${escapeHtml(title)}"></canvas></div>${table}</article>`;
    }

    async function renderAdmin(view) {
        const user = state.user;
        view.innerHTML = `
            <header class="admin-head">
                <div>
                    <p class="hero-greeting">${escapeHtml(user.nombre)} · ${escapeHtml(AREAS[user.area] || "")}</p>
                    <h1 class="section-title">Panel administrativo</h1>
                    <p class="section-desc">Revisa lo que llega, responde a cada estudiante y sigue los indicadores de tu área.</p>
                </div>
                <img src="/static/img/img1.png" alt="UTS" class="admin-logo" onerror="this.remove()">
            </header>
            <div id="admin-kpis" class="kpi-row">${'<div class="skeleton"></div>'.repeat(4)}</div>
            <div id="admin-charts" class="chart-grid"><div class="skeleton" style="grid-column:1/-1;min-height:300px"></div></div>
            <section class="manage">
                <div class="manage-head">
                    <h2 class="list-title">Gestión de solicitudes</h2>
                    <div class="manage-tabs" id="manage-tabs"></div>
                </div>
                <div class="manage-filters">
                    <label class="filter"><span>Estado</span><select id="f-estado"></select></label>
                    <label class="filter grow"><span>Buscar</span><input type="search" id="f-q" placeholder="Nombre, correo, servicio, asignatura..."></label>
                    <button class="btn-ghost" id="f-refresh"><i class="fa-solid fa-rotate"></i> Actualizar</button>
                </div>
                <div id="manage-list">${skeleton(3)}</div>
            </section>`;

        let qTimer;
        $("#f-q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.admin.q = e.target.value.trim(); loadAdminList(); }, 300); });
        $("#f-estado").addEventListener("change", (e) => { state.admin.estado = e.target.value; loadAdminList(); });
        $("#f-refresh").addEventListener("click", () => { loadResumen(); loadAdminList(); });

        await loadResumen();
        const tipos = state.admin.resumen?.tipos || [];
        if (!tipos.includes(state.admin.tipo)) { state.admin.tipo = tipos[0]; state.admin.estado = ""; }
        state.admin.q = "";
        renderTabs();
        loadAdminList();
    }

    async function loadResumen() {
        let r;
        try { r = await api("/api/admin/resumen"); }
        catch (err) {
            if (state.section !== "admin") return;
            $("#admin-kpis").innerHTML = `<div class="notice" role="alert"><i class="fa-solid fa-circle-exclamation"></i><p>${escapeHtml(err.message)}</p></div>`;
            return;
        }
        if (state.section !== "admin") return;
        const soft = Boolean(state.admin.resumen) && $("#admin-kpis .kpi-num");
        state.admin.resumen = r;
        const k = r.kpis;
        if (soft) {
            // Actualización suave: los números cuentan y los gráficos se redibujan sin parpadeo.
            const vals = [k.por_atender, k.para_hoy, k.resueltos_mes, k.estudiantes];
            $$("#admin-kpis .kpi-num").forEach((el, i) => countUp(el, vals[i]));
            updateCharts(r);
            return;
        }
        $("#admin-kpis").innerHTML = [
            ["fa-inbox", k.por_atender, "Por atender", "Pendientes, radicadas o en revisión", "accent"],
            ["fa-calendar-day", k.para_hoy, "Citas y tutorías hoy", "Pendientes o confirmadas para hoy", ""],
            ["fa-circle-check", k.resueltos_mes, "Resueltas este mes", "Atendidas o aprobadas", ""],
            ["fa-user-graduate", k.estudiantes, "Estudiantes registrados", "Cuentas creadas en ConectaUTS", ""]
        ].map(([icon, n, label, sub, cls]) => `<article class="kpi ${cls}"><span class="kpi-icon"><i class="fa-solid ${icon}"></i></span>
            <div><p class="kpi-num" data-target="${n}">0</p><p class="kpi-label">${label}</p><p class="kpi-sub">${sub}</p></div></article>`).join("");
        $$("#admin-kpis .kpi-num").forEach((el) => countUp(el, Number(el.dataset.target)));
        stagger($("#admin-kpis"));
        renderCharts(r);
    }

    // Datos de cada gráfico a partir del resumen (se reutiliza al actualizar).
    function chartData(r) {
        const est = {};
        r.tipos.forEach((t) => Object.entries(r.estados[t] || {}).forEach(([e, n]) => { est[e] = (est[e] || 0) + n; }));
        const estOrder = ["pendiente", "radicada", "en revisión", "confirmada", "atendida", "aprobada", "rechazada", "cancelada"].filter((e) => e in est);
        return {
            "ch-dias": { labels: r.dias.map(fmtCorta), series: r.tipos.map((t) => r.por_dia[t]) },
            "ch-estados": { labels: estOrder.map((e) => ESTADOS[e]), series: [estOrder.map((e) => est[e])] },
            "ch-servicios": r.servicios && { labels: Object.keys(r.servicios), series: [Object.values(r.servicios)] },
            "ch-asignaturas": r.asignaturas && { labels: Object.keys(r.asignaturas), series: [Object.values(r.asignaturas)] },
            "ch-beneficios": r.beneficios && { labels: Object.keys(r.beneficios), series: [Object.values(r.beneficios)] }
        };
    }

    function updateCharts(r) {
        const data = chartData(r);
        let rebuilt = false;
        state.charts.forEach((c) => {
            const d = data[c.canvas.id];
            if (!d) return;
            if (d.series.length !== c.data.datasets.length) { rebuilt = true; return; }
            c.data.labels = d.labels;
            d.series.forEach((vals, i) => { c.data.datasets[i].data = vals; });
            c.update();
        });
        if (rebuilt || !state.charts.length) { renderCharts(r); return; }
        // Las tablas de datos también se actualizan.
        Object.entries(data).forEach(([id, d]) => {
            const det = $(`#${id}`)?.closest(".chart-card")?.querySelector("details table tbody");
            if (!d || !det) return;
            det.innerHTML = d.labels.map((l, i) => `<tr><td>${escapeHtml(l)}</td>${d.series.map((s) => `<td>${escapeHtml(s[i])}</td>`).join("")}</tr>`).join("");
        });
    }

    function renderCharts(r) {
        destroyCharts();
        const box = $("#admin-charts");
        const labels = r.dias.map(fmtCorta);
        const cards = [];
        cards.push(chartCard("ch-dias", "Solicitudes recibidas", "Últimos 14 días, por tipo",
            dataTable(["Día", ...r.tipos.map((t) => TIPOS[t].corto)], r.dias.map((d, i) => [fmtCorta(d), ...r.tipos.map((t) => r.por_dia[t][i])])), true));
        const est = {};
        r.tipos.forEach((t) => Object.entries(r.estados[t] || {}).forEach(([e, n]) => { est[e] = (est[e] || 0) + n; }));
        const estOrder = ["pendiente", "radicada", "en revisión", "confirmada", "atendida", "aprobada", "rechazada", "cancelada"].filter((e) => e in est);
        cards.push(chartCard("ch-estados", "Estado de las solicitudes", "Total acumulado", dataTable(["Estado", "Cantidad"], estOrder.map((e) => [ESTADOS[e], est[e]]))));
        if (r.servicios) cards.push(chartCard("ch-servicios", "Citas por servicio", "Total acumulado", dataTable(["Servicio", "Citas"], Object.entries(r.servicios))));
        if (r.asignaturas) cards.push(chartCard("ch-asignaturas", "Asignaturas más pedidas", "Tutorías y monitorías", dataTable(["Asignatura", "Solicitudes"], Object.entries(r.asignaturas))));
        if (r.beneficios) cards.push(chartCard("ch-beneficios", "Beneficios solicitados", "Total acumulado", dataTable(["Beneficio", "Solicitudes"], Object.entries(r.beneficios))));
        box.innerHTML = cards.join("");
        stagger(box);

        if (!window.Chart) {
            box.insertAdjacentHTML("afterbegin", '<p class="notice"><i class="fa-solid fa-circle-info"></i> No se pudieron cargar los gráficos; abre «Ver datos en tabla» en cada tarjeta.</p>');
            return;
        }
        Chart.defaults.font.family = '"Public Sans", system-ui, sans-serif';
        Chart.defaults.font.size = 12;
        Chart.defaults.color = "#5D6E65";
        Chart.defaults.animation = reduceMotion ? false : { duration: 700, easing: "easeOutQuart" };
        const grid = { color: "#E6ECE5" };
        const base = { responsive: true, maintainAspectRatio: false, plugins: { tooltip: { backgroundColor: "#14261E", padding: 10, cornerRadius: 8 } } };
        const make = (id, cfg) => { const el = $(`#${id}`); if (el) state.charts.push(new Chart(el, cfg)); };

        make("ch-dias", {
            type: "bar",
            data: { labels, datasets: r.tipos.map((t) => ({ label: TIPOS[t].corto, data: r.por_dia[t], backgroundColor: TIPOS[t].color, borderRadius: 4, borderSkipped: "start", borderColor: "#fff", borderWidth: { top: 2 }, maxBarThickness: 28 })) },
            options: { ...base, plugins: { ...base.plugins, legend: { display: r.tipos.length > 1, position: "top", align: "end", labels: { boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 3 } } },
                scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid } } }
        });
        const hbar = (id, entries, color) => make(id, {
            type: "bar",
            data: { labels: entries.map(([k]) => k), datasets: [{ data: entries.map(([, v]) => v), backgroundColor: color, borderRadius: 4, borderSkipped: "start", maxBarThickness: 22 }] },
            options: { ...base, indexAxis: "y", plugins: { ...base.plugins, legend: { display: false } },
                scales: { x: { beginAtZero: true, ticks: { precision: 0 }, grid }, y: { grid: { display: false } } } }
        });
        hbar("ch-estados", estOrder.map((e) => [ESTADOS[e], est[e]]), "#0F5C40");
        if (r.servicios) hbar("ch-servicios", Object.entries(r.servicios), TIPOS.citas.color);
        if (r.asignaturas) hbar("ch-asignaturas", Object.entries(r.asignaturas), TIPOS.tutorias.color);
        if (r.beneficios) hbar("ch-beneficios", Object.entries(r.beneficios), TIPOS.beneficios.color);
    }

    function renderTabs() {
        const r = state.admin.resumen;
        if (!r) return;
        const abiertos = { citas: ["pendiente"], tutorias: ["pendiente"], beneficios: ["radicada", "en revisión"] };
        $("#manage-tabs").innerHTML = r.tipos.map((t) => {
            const n = abiertos[t].reduce((a, e) => a + (r.estados[t]?.[e] || 0), 0);
            return `<button class="tab${t === state.admin.tipo ? " active" : ""}" data-tab="${t}">
                <i class="fa-solid ${TIPOS[t].icon}"></i> ${TIPOS[t].nombre}${n ? `<span class="tab-count">${n}</span>` : ""}</button>`;
        }).join("");
        $("#f-estado").innerHTML = `<option value="">Todos</option>` + ESTADOS_TIPO[state.admin.tipo].map((e) =>
            `<option value="${escapeHtml(e)}"${e === state.admin.estado ? " selected" : ""}>${ESTADOS[e]}</option>`).join("");
    }

    function setAdminTab(tipo) {
        state.admin.tipo = tipo;
        state.admin.estado = "";
        renderTabs();
        loadAdminList();
    }

    let listToken = 0;
    async function loadAdminList() {
        const a = state.admin;
        if (!a.tipo) return;
        const token = ++listToken;
        const params = new URLSearchParams({ tipo: a.tipo });
        if (a.estado) params.set("estado", a.estado);
        if (a.q) params.set("q", a.q);
        const list = $("#manage-list");
        let d;
        try { d = await api(`/api/admin/solicitudes?${params}`); }
        catch (err) {
            if (token === listToken && list) list.innerHTML = `<div class="notice" role="alert"><i class="fa-solid fa-circle-exclamation"></i><p>${escapeHtml(err.message)}</p></div>`;
            return;
        }
        if (token !== listToken || state.section !== "admin") return;
        a.transiciones = d.transiciones;
        list.innerHTML = d.items.length
            ? `<table class="manage-table"><thead><tr><th>Estudiante</th><th>Solicitud</th><th>Estado</th><th>Acciones</th></tr></thead>
                <tbody>${d.items.map((it) => adminRow(a.tipo, it)).join("")}</tbody></table>`
            : `<div class="req-empty"><p>No hay solicitudes ${a.estado ? `en estado «${ESTADOS[a.estado]}»` : ""}${a.q ? " que coincidan con la búsqueda" : ""}.</p></div>`;
    }

    function adminRow(tipo, it) {
        const [titulo, detalle] = detailOf(tipo, it);
        const e = it.estudiante || {};
        const acciones = (state.admin.transiciones[it.estado] || []).map((n) => {
            const ac = ACCIONES[n];
            return `<button class="act act-${ac.cls}" data-act="${escapeHtml(n)}" data-tipo="${tipo}" data-id="${escapeHtml(it.id)}" data-name="${escapeHtml(e.nombre || "")}" data-what="${escapeHtml(titulo)}">
                <i class="fa-solid ${ac.icon}"></i> ${ac.label}</button>`;
        }).join("");
        return `<tr id="row-${escapeHtml(it.id)}">
            <td><div class="who"><span class="who-avatar">${escapeHtml((e.nombre || "?").charAt(0).toUpperCase())}</span>
                <div><strong>${escapeHtml(e.nombre)}</strong><span>${escapeHtml(e.correo)}</span>${e.programa ? `<span>${escapeHtml(e.programa)}</span>` : ""}</div></div></td>
            <td><div class="cell-stack"><strong>${escapeHtml(titulo)}</strong><span class="cell-sub">${escapeHtml(detalle)}</span>
                ${it.observacion ? `<span class="cell-note"><i class="fa-solid fa-comment-dots"></i> ${escapeHtml(it.observacion)}</span>` : ""}
                <span class="cell-date">Recibida el ${escapeHtml(fmtFecha(it.creado_en))}</span></div></td>
            <td>${badge(it.estado)}</td>
            <td><div class="acts">${acciones || '<span class="cell-sub">Sin acciones</span>'}</div></td>
        </tr>`;
    }

    let pendingDecision = null;
    function adminAction(btn) {
        const { act, tipo, id, name, what } = btn.dataset;
        if (["rechazada", "cancelada"].includes(act)) {
            pendingDecision = { act, tipo, id };
            $("#decision-title").textContent = `${ACCIONES[act].label}: ${what}`;
            $("#decision-desc").textContent = `${name} verá esta observación en Mis solicitudes y Conecta AI podrá explicársela.`;
            $("#decision-label").textContent = "Observación para el estudiante (obligatoria)";
            $("#decision-note").value = "";
            $("#decision-error").textContent = "";
            $("#decision-submit").textContent = ACCIONES[act].label;
            openModal("decision-modal");
            $("#decision-note").focus();
            return;
        }
        changeState(tipo, id, act, "", btn);
    }

    $("#decision-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const note = $("#decision-note").value.trim();
        if (!note) { $("#decision-error").textContent = "Escribe el motivo para que el estudiante sepa qué hacer."; return; }
        const btn = $("#decision-submit");
        setLoading(btn, true, "Guardando...");
        const ok = await changeState(pendingDecision.tipo, pendingDecision.id, pendingDecision.act, note, null);
        setLoading(btn, false);
        if (ok) closeModal($("#decision-modal"));
        else $("#decision-error").textContent = ok === false ? "No se pudo guardar. Revisa el mensaje e inténtalo de nuevo." : "";
    });

    async function changeState(tipo, id, estado, observacion, btn) {
        if (btn) btn.disabled = true;
        try {
            const d = await api(`/api/admin/solicitudes/${tipo}/${id}/estado`, { method: "POST", body: { estado, observacion } });
            const row = $(`#row-${CSS.escape(id)}`);
            if (row) {
                row.outerHTML = adminRow(tipo, d.item);
                $(`#row-${CSS.escape(id)}`)?.classList.add("row-flash");
            }
            toast(`Solicitud: ${ESTADOS[estado]}`);
            loadResumen().then(renderTabs);
            return true;
        } catch (err) {
            if (btn) btn.disabled = false;
            toast(err.message);
            return false;
        }
    }

    /* ======================================================================
       7. CHAT CONECTA AI (panel desplegable)
       ====================================================================== */
    const panel = $("#chat-panel");
    const launcher = $("#chat-launcher");
    const chatBox = $("#chat-container");
    const chatInput = $("#chat-input");

    function toggleChat(open = panel.hidden || panel.classList.contains("closing")) {
        clearTimeout(panel._closeTimer);
        if (open) {
            panel.classList.remove("closing");
            panel.hidden = false;
        } else if (!panel.hidden) {
            panel.classList.add("closing");
            panel._closeTimer = setTimeout(() => { panel.hidden = true; panel.classList.remove("closing"); }, CLOSE_MS);
        }
        launcher.classList.toggle("is-open", open);
        launcher.setAttribute("aria-expanded", open);
        if (open) {
            $("#launcher-dot").hidden = true;
            launcher.classList.remove("has-news");
            chatBox.scrollTop = chatBox.scrollHeight;
            chatInput.focus();
        }
        saveChat();
    }
    launcher.addEventListener("click", () => toggleChat());
    $("#close-chat").addEventListener("click", () => toggleChat(false));

    function askAI(question) {
        toggleChat(true);
        sendQuestion(question);
    }

    // La conversación se guarda en esta pestaña para no perderla al recargar.
    function saveChat() {
        try {
            sessionStorage.setItem("conecta-chat", JSON.stringify({ history: state.history.slice(-24), session: state.chatSession, open: !panel.hidden && !panel.classList.contains("closing") }));
        } catch { /* almacenamiento no disponible */ }
    }
    function loadChat() {
        try {
            const saved = JSON.parse(sessionStorage.getItem("conecta-chat") || "null");
            if (!saved) return;
            state.chatSession = saved.session || state.chatSession;
            state.history = Array.isArray(saved.history) ? saved.history : [];
            state.history.forEach((m) => appendMessage(m.role, m.content, { local: m.local }));
            if (saved.open) toggleChat(true);
        } catch { /* sin conversación guardada */ }
    }

    function setStatus(online) {
        $("#ai-status-text").textContent = online ? "En línea" : "Modo básico (sin IA)";
        $("#ai-dot").classList.toggle("active", online);
    }

    function showWelcome(text) {
        chatBox.innerHTML = `<div class="welcome-chat" id="welcome-chat">
            <div class="welcome-icon"><img src="/static/img/img1.png" alt="" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'fa-solid fa-robot'}))"></div><p>${text}</p></div>`;
    }

    function appendMessage(role, text, opts = {}) {
        $("#welcome-chat")?.remove();
        const row = document.createElement("div");
        row.className = `msg ${role}`;
        if (role !== "user") row.innerHTML = '<div class="msg-avatar"><i class="fa-solid fa-robot"></i></div>';
        const bubble = document.createElement("div");
        bubble.className = "bubble";
        if (role === "user") bubble.textContent = text;
        else bubble.innerHTML = renderRich(text);
        if (opts.local) bubble.insertAdjacentHTML("beforeend", '<span class="local-tag">Respondido con la información guardada en ConectaUTS</span>');
        row.appendChild(bubble);
        chatBox.appendChild(row);
        chatBox.scrollTop = chatBox.scrollHeight;
        return row;
    }

    function renderSuggestions() {
        const box = $("#chat-suggestions");
        box.innerHTML = "";
        (KB.secciones[state.section].sugerencias || []).forEach((q) => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = q;
            b.disabled = state.busy;
            b.addEventListener("click", () => sendQuestion(q));
            box.appendChild(b);
        });
    }

    function setBusy(v) {
        state.busy = v;
        $("#send-btn").disabled = v;
        $$("#chat-suggestions button").forEach((b) => { b.disabled = v; });
    }

    function aiErrorMessage(status, info) {
        if (status === 503) return "El asistente de IA no está configurado en el servidor.";
        if (status === 429) return "Se hicieron muchas preguntas seguidas. Espera un minuto.";
        if (status === 401 || status === 403) return "La clave de OpenRouter no es válida.";
        if (status === 402) return "La cuenta de OpenRouter no tiene saldo.";
        return info ? `La IA respondió con un error: ${String(info).slice(0, 140)}` : `La IA respondió con un error (${status}).`;
    }

    function finishAnswer(answer, local) {
        appendMessage("assistant", answer, { local });
        state.history.push({ role: "assistant", content: answer, local });
        if (panel.hidden || panel.classList.contains("closing")) {
            $("#launcher-dot").hidden = false;
            launcher.classList.remove("has-news");
            void launcher.offsetWidth;
            launcher.classList.add("has-news");
        }
        saveChat();
    }

    async function requestAnswer() {
        const question = state.history[state.history.length - 1].content;
        const ctx = { section: state.section, loggedIn: Boolean(state.user), userName: state.user ? firstName(state.user) : "" };
        setBusy(true);
        const typing = appendMessage("assistant", "");
        typing.querySelector(".bubble").innerHTML = '<div class="typing" aria-label="Conecta AI está escribiendo"><i></i><i></i><i></i></div>';
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), CHAT.timeoutMs);

        try {
            const res = await fetch(CHAT.url, {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                signal: controller.signal,
                body: JSON.stringify({
                    session_id: state.chatSession,
                    section: state.section,
                    temperature: CHAT.temperature,
                    messages: [
                        { role: "system", content: buildSystemPrompt(KB, ctx) },
                        ...state.history.slice(-CHAT.historyLimit).map(({ role, content }) => ({ role, content }))
                    ]
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw Object.assign(new Error(aiErrorMessage(res.status, data?.error?.message)), { status: res.status });
            const content = data?.choices?.[0]?.message?.content;
            const answer = typeof content === "string" ? content.trim() : "";
            if (!answer) throw new Error("La IA no devolvió una respuesta.");
            typing.remove();
            setStatus(true);
            finishAnswer(answer, false);
        } catch (err) {
            // Si la IA falla, se responde con la base de conocimiento local.
            typing.remove();
            const reason = err.name === "AbortError" ? "La IA tardó demasiado en responder." : err.status === undefined && err instanceof TypeError ? "No hay conexión con el servidor." : err.message;
            if (err.status === 503) setStatus(false);
            finishAnswer(localAnswer(KB, question, ctx), true);
            const note = appendMessage("error", `${reason} Te respondí con la información guardada.`);
            if (err.status !== 503) {
                const retry = document.createElement("button");
                retry.type = "button";
                retry.className = "retry-btn";
                retry.textContent = "Reintentar con la IA";
                retry.addEventListener("click", () => {
                    if (state.busy) return;
                    note.remove();
                    chatBox.lastElementChild?.remove();   // quita la respuesta local
                    state.history.pop();
                    requestAnswer();
                });
                note.querySelector(".bubble").appendChild(retry);
            }
        } finally {
            clearTimeout(timer);
            setBusy(false);
            if (state.history.length > 24) state.history = state.history.slice(-24);
            saveChat();
        }
    }

    function sendQuestion(text) {
        const question = String(text || "").trim();
        if (!question || state.busy) return;
        appendMessage("user", question);
        state.history.push({ role: "user", content: question });
        saveChat();
        requestAnswer();
    }

    function resizeInput() {
        chatInput.style.height = "auto";
        chatInput.style.height = Math.min(chatInput.scrollHeight, 110) + "px";
    }
    chatInput.addEventListener("input", resizeInput);
    chatInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            $("#chat-form").requestSubmit();
        }
    });
    $("#chat-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const q = chatInput.value;
        chatInput.value = "";
        resizeInput();
        sendQuestion(q);
    });
    $("#clear-chat").addEventListener("click", () => {
        if (state.busy) return;
        state.history = [];
        state.chatSession = newId();
        showWelcome("Conversación nueva. ¿En qué te ayudo?");
        saveChat();
    });

    /* ---------------- Arranque ---------------- */
    showWelcome("Soy <strong>Conecta AI</strong>. Pregúntame por citas de salud, tutorías, becas o cómo llegar a tu sede.");
    loadChat();
    const startHash = location.hash.slice(1) || "inicio";
    goTo(startHash === "admin" || startHash === "solicitudes" ? "inicio" : startHash);
    api("/api/me").then((d) => {
        if (!d.user) return;
        setUser(d.user);
        if (startHash === "admin" || startHash === "solicitudes") goTo(startHash);
    }).catch(() => { /* sin sesión */ });
    fetch("/health").then((r) => r.json()).then((h) => setStatus(Boolean(h.ai))).catch(() => setStatus(false));
});
