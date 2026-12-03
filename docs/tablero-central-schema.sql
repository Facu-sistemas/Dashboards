-- Fotos mensuales del Tablero central: el valor de cada indicador al cierre del mes (para la tendencia y el historial).
-- Las saca solo el cron de Vercel el último día del mes (~23 h) o el dev con el botón "Guardar foto ahora".
-- Correr una sola vez en el SQL editor de Supabase.

create table if not exists tablero_central_cierres (
  mes text primary key check (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  datos jsonb not null,            -- { "<id indicador>": { valor: number|null, detalle?: string } }
  cerrado_por text,
  cerrado_en timestamptz not null default now(),
  automatico boolean not null default false
);

alter table tablero_central_cierres enable row level security;  -- default-deny: solo vía /api
grant select, insert, update, delete on public.tablero_central_cierres to service_role;
