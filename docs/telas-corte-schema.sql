-- Producción > Telas cortadas: estado compartido (una sola fila).
-- Correr en el SQL editor de Supabase. Sin esta tabla el tab funciona con la lista de la planilla, pero guarda solo en el navegador de cada persona.
create table if not exists telas_corte_estado (
  id integer primary key check (id = 1),
  datos jsonb not null,
  actualizado_por text,
  updated_at timestamptz not null default now()
);
alter table telas_corte_estado enable row level security;  -- default-deny, acceso solo vía /api
grant select, insert, update, delete on public.telas_corte_estado to service_role;  -- sin esto, "permission denied"
