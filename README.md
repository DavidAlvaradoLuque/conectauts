# ConectaUTS

Aplicación web de servicios estudiantiles de la **Institución Universitaria Tecnológica de Santander (UTS)**, con el asistente virtual **Conecta AI**, desplegada en **Amazon Web Services**.

Proyecto final de **Cloud Computing** · Docente: Manny Lean · Noviembre de 2026

**Integrantes:** David Alberto Alvarado Luque · _(integrante 2)_ · _(integrante 3)_ · _(integrante 4)_

![Arquitectura de ConectaUTS](docs/arquitectura.png)

## Qué hace

- **Estudiantes:** crean su cuenta con el correo `@correo.uts.edu.co`, agendan citas de salud y tutorías, aplican a becas y subsidios, y siguen cada solicitud en **Mis solicitudes**.
- **Personal administrativo:** desde el **Panel administrativo** ve indicadores y gráficos, y confirma, atiende, aprueba o rechaza solicitudes, dejando una observación para el estudiante.
- **Conecta AI:** chat desplegable que responde con información de la UTS y conoce las solicitudes del estudiante. Si la IA falla, responde con la información guardada.

## Evidencias

Capturas de todo el flujo (estudiante, Conecta AI y panel administrativo) en la carpeta [`evidencias/`](evidencias/README.md).

| Inicio del estudiante | Panel administrativo |
|---|---|
| ![](evidencias/07_inicio_estudiante_con_resumen.png) | ![](evidencias/14_panel_administrativo_indicadores.png) |
| **Conecta AI** | **Gestión de solicitudes** |
| ![](evidencias/11_conecta_ai_proxima_cita.png) | ![](evidencias/16_gestion_de_solicitudes.png) |

## Tecnologías

| Capa | Tecnología |
|---|---|
| Frontend | HTML5, CSS3, JavaScript, Chart.js, plantilla Jinja2 |
| Backend | Python 3.11, Flask, Gunicorn |
| Base de datos | Supabase (PostgreSQL) con seguridad a nivel de fila |
| IA | OpenRouter + Google Gemini 2.5 Flash Lite |
| Infraestructura | AWS EC2, Docker, grupo de seguridad (puertos 5000 y 22) |

## Estructura

```
├── app.py                 Servidor Flask (API, roles, panel, chat)
├── templates/index.html   Página principal
├── static/
│   ├── app.js             Lógica de la página, panel y chat
│   ├── styles.css         Estilos y animaciones
│   ├── knowledge.js       Información de la UTS para Conecta AI
│   └── img/               Logo e ilustración del campus
├── supabase.sql           Tablas, reglas, roles y permisos
├── Dockerfile             Imagen de la aplicación
├── actualizar.sh          Construye y reinicia el contenedor
├── .env.example           Variables de entorno necesarias
├── docs/                  Documento del proyecto y diagrama
└── evidencias/            Capturas de la aplicación
```

## Despliegue en AWS EC2

1. **Supabase:** crea un proyecto, abre *SQL Editor*, pega el contenido de `supabase.sql` y pulsa **Run**. Copia la *Project URL* y la **clave secreta** (`sb_secret_…` o `service_role`), no la `anon`.
2. **Security Group de la EC2:** abre el puerto **5000** (y el 22 para administrar).
3. **En la consola de la EC2:**
   ```bash
   sudo dnf install -y git docker      # Amazon Linux 2023 (en Amazon Linux 2: sudo yum install -y git docker)
   sudo systemctl enable --now docker
   git clone https://github.com/USUARIO/conectauts.git
   cd conectauts
   cp .env.example .env
   nano .env                           # completa las claves
   sed -i '/^FLASK_SECRET_KEY=/d' .env && echo "FLASK_SECRET_KEY=$(openssl rand -hex 32)" >> .env
   bash actualizar.sh
   ```
4. Debe responder `{"admins":true,"ai":true,"db":true,"ok":true}`. Abre `http://IP_PUBLICA:5000`.

Para actualizar después de cambios: `git pull && bash actualizar.sh`.

## Cuentas administrativas

Se crean solas al arrancar, con la contraseña definida en `ADMIN_PASSWORD`. Aparecen como **acceso rápido** en la ventana de inicio de sesión.

| Correo | Gestiona |
|---|---|
| `admin@uts.edu.co` | Todo |
| `bienestar@uts.edu.co` | Citas de salud |
| `academico@uts.edu.co` | Tutorías y monitorías |
| `beneficios@uts.edu.co` | Becas, subsidios y apoyos |

## Seguridad

- Las claves solo viven en el archivo `.env` del servidor, que está excluido del repositorio (`.gitignore`). **Nunca subas el `.env`.**
- Contraseñas cifradas con scrypt, sesiones con cookies firmadas y límites de peticiones por IP.

## Documentación

El documento completo del proyecto (problema, objetivos, requerimientos, desarrollo, evaluación, conclusiones y bibliografía) está en [`docs/Proyecto_ConectaUTS.docx`](docs/Proyecto_ConectaUTS.docx).
