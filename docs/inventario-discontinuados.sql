-- Marcas manuales de "discontinuado" para Compras > Inventario inmovilizado.
-- Sin fila: es discontinuado si estaba marcado en el archivo de escenarios o si el producto está archivado en Odoo.
-- Con fila: manda la marca (true = discontinuado, false = no lo es).
create table if not exists public.inventario_discontinuados (
  sku text primary key,
  discontinuado boolean not null,
  actualizado_por text,
  updated_at timestamptz not null default now()
);
alter table public.inventario_discontinuados enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe.
