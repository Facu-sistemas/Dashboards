-- Tablero "Sistema de Gestión (ISO 9001)" en Gestión de Calidad.
-- Una fila por sección del tablero; el contenido entero va en jsonb.
-- Correr una sola vez en el SQL editor de Supabase.

create table if not exists calidad_sgc (
  seccion text primary key check (seccion in ('general', 'colchones', 'hallazgos', 'acciones', 'recall', 'procedimientos')),
  datos jsonb not null,
  actualizado_por text,
  updated_at timestamptz not null default now()
);

alter table calidad_sgc enable row level security;  -- default-deny: solo se accede vía /api/calidad-sgc
grant select, insert, update, delete on public.calidad_sgc to service_role;
