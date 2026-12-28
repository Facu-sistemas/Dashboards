-- Presupuesto de compras de cada mes, congelado antes de que empiece (Compras › Resumen y tarjeta «Cumplimiento del presupuesto de compras»).
-- El Plan de compras se recalcula todos los días con el stock de hoy: sin esta foto, el presupuesto del mes bajaría a medida que se compra.
-- El cron de las 23:05 pisa cada noche la foto del mes SIGUIENTE; cuando el mes empieza, queda fija.
-- Correr una sola vez en el SQL editor de Supabase, antes del 31/12/2026 a las 23 h para que enero 2027 tenga presupuesto.

create table if not exists public.presupuesto_compras_fotos (
  mes text primary key check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),   -- AAAA-MM
  lineas jsonb not null,                                          -- un insumo por elemento: id, nombre, categoria, reventa, nuevo ($), pedido ($), precio
  tomada_en timestamptz not null default now()
);

alter table public.presupuesto_compras_fotos enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe.
grant all on public.presupuesto_compras_fotos to service_role;

-- Para volver atrás (se pierden los presupuestos fijados; los meses desde enero 2027 quedan «Sin dato»):
-- drop table if exists public.presupuesto_compras_fotos;
