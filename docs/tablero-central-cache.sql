-- Caché del Tablero central: el último valor calculado de cada indicador (y su línea de 12 meses), para mostrarlo al instante
-- al abrir el tablero mientras se recalcula por detrás contra Odoo. Una fila por clave, se pisa en cada cálculo.
-- Claves: 'valor:<indicador>:<YYYY-MM>' y 'serie:<indicador>:<YYYY-MM>'. Correr una sola vez en el SQL editor de Supabase.

create table if not exists tablero_central_cache (
  clave text primary key,
  datos jsonb not null,
  calculado_en timestamptz not null default now()
);

alter table tablero_central_cache enable row level security;  -- default-deny: solo vía /api
grant select, insert, update, delete on public.tablero_central_cache to service_role;
