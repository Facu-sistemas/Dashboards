-- Precios de compra editados en la web (Compras › Presupuesto de compras), por insumo y rol del proveedor.
-- Sirven para valorizar compras, OC a emitir y pago con más precisión que Odoo (que guarda 2 decimales: 0,02 USD en vez de 0,0239).
-- No tocan Odoo: si no hay fila, se usa lo de Odoo (precio del proveedor en la pestaña Compra o el costo del producto).
-- Correr una sola vez en el SQL editor de Supabase.

create table if not exists public.plan_compras_precios (
  product_id integer not null,                    -- product.product de Odoo
  rol text not null check (rol in ('principal', 'respaldo')),
  nombre text not null,                           -- nombre del insumo al momento de cargarlo (referencia)
  proveedor text not null default '',
  precio numeric not null check (precio >= 0),
  moneda text not null check (moneda in ('ARS', 'USD')),
  motivo text not null default '',
  actualizado_por text,
  updated_at timestamptz not null default now(),
  primary key (product_id, rol)
);

alter table public.plan_compras_precios enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe; el permiso (Marly y dev) lo controla la API.
grant all on public.plan_compras_precios to service_role;

-- Para volver atrás (se pierden los precios editados y todo vuelve a tomar los precios de Odoo):
-- drop table if exists public.plan_compras_precios;
