-- Cierres mensuales del tablero SGC ISO 9001 (Gestión de Calidad): una foto de todas las secciones por mes,
-- para comparar mes a mes qué subió, qué bajó y qué es nuevo.
-- La foto la saca solo el cron de Vercel el último día del mes (~23 h) o alguien con el botón "Cerrar mes ahora".
-- Correr una sola vez en el SQL editor de Supabase.

create table if not exists calidad_sgc_cierres (
  mes text primary key check (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  datos jsonb not null,            -- { general, colchones, hallazgos, acciones, recall, procedimientos } tal como estaban
  cerrado_por text,
  cerrado_en timestamptz not null default now(),
  automatico boolean not null default false,
  tardio boolean not null default false  -- se cerró después de terminado el mes (no corrió el cron ese día)
);

alter table calidad_sgc_cierres enable row level security;  -- default-deny: solo vía /api
grant select, insert, update, delete on public.calidad_sgc_cierres to service_role;
