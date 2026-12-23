-- Compras > Plan de ventas y compras MP: política de inventario editable desde la web + registro de lo que se manda a Odoo.
-- Correr una vez en el SQL Editor de Supabase. Es seguro repetirlo.
-- Sin estas tablas el tab sigue funcionando con la política por defecto (la de la planilla), pero no deja editar ni mandar a Odoo.

-- 1) Parámetros de la política (una sola fila): lead time por origen, semanas de seguridad por origen y clase, cortes del ABC,
--    meses de historia y si el lead time de cada insumo se toma del proveedor en Odoo.
create table if not exists public.plan_compras_parametros (
  id integer primary key default 1 check (id = 1),
  datos jsonb not null,
  actualizado_por text,
  updated_at timestamptz not null default now()
);

-- 2) Excepciones por insumo (ej. MDF): lo que se carga acá le gana a Odoo, a la planilla y a la política. Motivo obligatorio.
create table if not exists public.plan_compras_excepciones (
  product_id integer primary key,                 -- product.product de Odoo
  nombre text not null,                           -- nombre al momento de cargarla (referencia)
  lead_time_dias numeric check (lead_time_dias is null or lead_time_dias between 0 and 730),
  seguridad_semanas numeric check (seguridad_semanas is null or seguridad_semanas between 0 and 52),
  clase_fija text check (clase_fija is null or clase_fija in ('A', 'B', 'C')),
  multiplo numeric check (multiplo is null or multiplo > 0),
  minimo_compra numeric check (minimo_compra is null or minimo_compra >= 0),
  coeficiente numeric check (coeficiente is null or coeficiente >= 0),
  min_fijo numeric check (min_fijo is null or min_fijo >= 0),
  max_fijo numeric check (max_fijo is null or max_fijo >= 0),
  no_exportar boolean not null default false,     -- no mandar su mín/máx a Odoo
  motivo text not null check (char_length(motivo) between 3 and 500),
  actualizado_por text,
  updated_at timestamptz not null default now()
);

-- 3) Registro de cada cambio en las reglas de reabastecimiento de Odoo (stock.warehouse.orderpoint): valor anterior y nuevo.
--    Es el respaldo para volver atrás (botón "Deshacer" en la pestaña, o a mano con los valores de "antes").
create table if not exists public.plan_compras_odoo_log (
  id bigserial primary key,
  lote uuid not null,                             -- todo lo que se mandó en un mismo clic
  orderpoint_id integer not null,
  product_id integer not null,
  nombre text not null,
  antes jsonb not null,                           -- {min, max, multiplo} en Odoo antes del cambio
  despues jsonb not null,                         -- {min, max, multiplo} que se escribió
  usuario text not null,
  created_at timestamptz not null default now(),
  deshecho_en timestamptz,
  deshecho_por text
);
create index if not exists plan_compras_odoo_log_lote on public.plan_compras_odoo_log (lote);
create index if not exists plan_compras_odoo_log_fecha on public.plan_compras_odoo_log (created_at desc);

alter table public.plan_compras_parametros enable row level security;
alter table public.plan_compras_excepciones enable row level security;
alter table public.plan_compras_odoo_log enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe; el permiso (Marly y dev) lo controlan las APIs.
-- Permiso para el rol del servidor: sin esto Supabase responde "permission denied" (42501) aunque la tabla exista.
grant all on public.plan_compras_parametros to service_role;
grant all on public.plan_compras_excepciones to service_role;
grant all on public.plan_compras_odoo_log to service_role;
grant usage, select on sequence public.plan_compras_odoo_log_id_seq to service_role;

-- Para volver atrás (se pierden la política editada, las excepciones y el registro de cambios en Odoo):
-- drop table if exists public.plan_compras_odoo_log;
-- drop table if exists public.plan_compras_excepciones;
-- drop table if exists public.plan_compras_parametros;
