-- ==========================================================================
-- ConectaUTS – base de datos en Supabase
-- Pega TODO este archivo en Supabase > SQL Editor > New query > Run.
-- Se puede ejecutar varias veces sin borrar datos. Si ya tenías la base de una
-- versión anterior, también sirve: agrega lo que falte (roles y respuestas).
-- ==========================================================================
create extension if not exists pgcrypto;

-- Estudiantes registrados en ConectaUTS
create table if not exists public.usuarios (
  id            uuid primary key default gen_random_uuid(),
  nombre        text not null check (char_length(nombre) between 2 and 120),
  correo        text not null unique check (correo ~* '^[^@\s]+@(correo\.)?uts\.edu\.co$'),
  password_hash text not null,
  programa      text,
  creado_en     timestamptz not null default now()
);

-- Citas de Salud y Bienestar
create table if not exists public.citas_salud (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.usuarios(id) on delete cascade,
  servicio    text not null check (servicio in ('Medicina general','Odontología','Psicología','Fisioterapia','Enfermería')),
  fecha       date not null,
  hora        time not null,
  motivo      text check (char_length(motivo) <= 500),
  estado      text not null default 'pendiente' check (estado in ('pendiente','confirmada','atendida','cancelada')),
  creado_en   timestamptz not null default now()
);
-- Un mismo servicio no puede tener dos citas activas a la misma hora
create unique index if not exists citas_salud_horario_unico
  on public.citas_salud (servicio, fecha, hora) where estado <> 'cancelada';
create index if not exists citas_salud_usuario on public.citas_salud (usuario_id, fecha);

-- Tutorías y monitorías
create table if not exists public.tutorias (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.usuarios(id) on delete cascade,
  tipo        text not null check (tipo in ('Tutoría con docente','Monitoría con par')),
  asignatura  text not null check (char_length(asignatura) between 2 and 120),
  modalidad   text not null check (modalidad in ('Presencial','Virtual')),
  fecha       date not null,
  hora        time not null,
  tema        text check (char_length(tema) <= 500),
  estado      text not null default 'pendiente' check (estado in ('pendiente','confirmada','atendida','cancelada')),
  creado_en   timestamptz not null default now()
);
create index if not exists tutorias_usuario on public.tutorias (usuario_id, fecha);

-- Solicitudes de becas, subsidios y apoyos
create table if not exists public.solicitudes_beneficio (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.usuarios(id) on delete cascade,
  beneficio   text not null check (beneficio in ('Matrícula gratuita (Puedo Estudiar)','Beca por excelencia académica','Auxiliatura','Convenio con alcaldía o Gobernación','Apoyo socioeconómico')),
  programa    text not null check (char_length(programa) between 2 and 160),
  semestre    int  not null check (semestre between 1 and 12),
  estrato     int  not null check (estrato between 1 and 6),
  motivo      text not null check (char_length(motivo) between 10 and 1000),
  estado      text not null default 'radicada' check (estado in ('radicada','en revisión','aprobada','rechazada','cancelada')),
  creado_en   timestamptz not null default now()
);
create index if not exists beneficios_usuario on public.solicitudes_beneficio (usuario_id, creado_en);

-- Historial del chat Conecta AI
create table if not exists public.chat_mensajes (
  id          bigint generated always as identity primary key,
  usuario_id  uuid references public.usuarios(id) on delete set null,
  sesion      text not null,
  rol         text not null check (rol in ('user','assistant')),
  contenido   text not null,
  seccion     text,
  creado_en   timestamptz not null default now()
);
create index if not exists chat_sesion on public.chat_mensajes (sesion, creado_en);

-- Seguridad: activa RLS sin políticas públicas. Así nadie puede leer ni
-- escribir con la clave pública (anon); solo el servidor Flask, que usa la
-- clave secreta (service_role / secret key).
alter table public.usuarios              enable row level security;
alter table public.citas_salud           enable row level security;
alter table public.tutorias              enable row level security;
alter table public.solicitudes_beneficio enable row level security;
alter table public.chat_mensajes         enable row level security;

-- ---------- Versión 5: roles administrativos y respuestas de Bienestar ----------
alter table public.usuarios add column if not exists rol  text not null default 'estudiante';
alter table public.usuarios add column if not exists area text;
alter table public.usuarios drop constraint if exists usuarios_rol_check;
alter table public.usuarios add constraint usuarios_rol_check check (rol in ('estudiante','admin'));
alter table public.usuarios drop constraint if exists usuarios_area_check;
alter table public.usuarios add constraint usuarios_area_check check (area is null or area in ('todas','salud','academico','beneficios'));

alter table public.citas_salud           add column if not exists observacion text check (char_length(observacion) <= 500);
alter table public.citas_salud           add column if not exists actualizado_en timestamptz;
alter table public.tutorias              add column if not exists observacion text check (char_length(observacion) <= 500);
alter table public.tutorias              add column if not exists actualizado_en timestamptz;
alter table public.solicitudes_beneficio add column if not exists observacion text check (char_length(observacion) <= 500);
alter table public.solicitudes_beneficio add column if not exists actualizado_en timestamptz;

create index if not exists citas_salud_estado on public.citas_salud (estado, fecha);
create index if not exists tutorias_estado on public.tutorias (estado, fecha);
create index if not exists beneficios_estado on public.solicitudes_beneficio (estado, creado_en);

-- Permisos para el servidor (clave secreta / service_role). En los proyectos
-- nuevos de Supabase las tablas creadas por SQL no reciben este permiso solas.
-- No se dan permisos a las claves públicas (anon / authenticated).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
