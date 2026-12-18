-- Esquema inicial del agente de ventas de Dentisalud.
-- Todo se accede desde el Worker de Cloudflare con la service role: RLS activado y sin políticas públicas.

create table contactos (
  id uuid primary key default gen_random_uuid(),
  canal text not null check (canal in ('whatsapp', 'instagram')),
  canal_id text not null,               -- número de WhatsApp o id de Instagram
  nombre text,
  telefono text,
  creado_en timestamptz not null default now(),
  unique (canal, canal_id)
);

create table prospectos (
  id uuid primary key default gen_random_uuid(),
  contacto_id uuid not null unique references contactos(id) on delete cascade,
  tratamiento_interes text,
  urgencia text check (urgencia in ('baja', 'media', 'alta')),
  obra_social text,
  etapa text not null default 'nuevo'
    check (etapa in ('nuevo', 'calificado', 'turno_ofrecido', 'turno_agendado', 'atendido', 'perdido')),
  motivo_no_compra text,
  benty_paciente_id text,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table mensajes (
  id bigint generated always as identity primary key,
  contacto_id uuid not null references contactos(id) on delete cascade,
  rol text not null check (rol in ('paciente', 'agente', 'equipo')),
  texto text not null,
  meta_message_id text unique,          -- evita procesar dos veces el mismo aviso de Meta
  creado_en timestamptz not null default now()
);
create index mensajes_contacto_idx on mensajes (contacto_id, creado_en desc);

-- Estado de cada chat: si una persona del equipo respondió, el agente se pausa.
create table conversaciones_estado (
  contacto_id uuid primary key references contactos(id) on delete cascade,
  bot_pausado_hasta timestamptz,
  ultimo_mensaje_paciente timestamptz
);

create table derivaciones (
  id bigint generated always as identity primary key,
  contacto_id uuid not null references contactos(id) on delete cascade,
  motivo text not null,
  resuelta boolean not null default false,
  creado_en timestamptz not null default now()
);

-- Fase 4: seguimientos programados de ventas no concretadas.
create table seguimientos (
  id bigint generated always as identity primary key,
  prospecto_id uuid not null references prospectos(id) on delete cascade,
  programado_para timestamptz not null,
  plantilla text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'cancelado')),
  enviado_en timestamptz
);

alter table contactos enable row level security;
alter table prospectos enable row level security;
alter table mensajes enable row level security;
alter table conversaciones_estado enable row level security;
alter table derivaciones enable row level security;
alter table seguimientos enable row level security;
