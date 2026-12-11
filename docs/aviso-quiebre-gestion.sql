-- Aviso de quiebre (Compras): estado de gestión de cada insumo, compartido por todo el equipo.
-- Una fila por (versión del aviso, insumo). Sin fila = "Sin gestionar". Reemplaza al "Visto" individual.
-- Correr una sola vez en el SQL editor de Supabase.

create table if not exists aviso_quiebre_gestion (
  version text not null,
  sku text not null,
  estado text not null check (estado in ('en_gestion', 'resuelto')),
  nota text not null default '',
  usuario text not null,
  updated_at timestamptz not null default now(),
  primary key (version, sku)
);

alter table aviso_quiebre_gestion enable row level security;  -- default-deny: solo se accede vía /api/aviso-quiebre-gestion
grant select, insert, update, delete on public.aviso_quiebre_gestion to service_role;
