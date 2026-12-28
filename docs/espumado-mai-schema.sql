-- Pestaña de prueba Test > Espumado (Mai): estado compartido (una sola fila).
-- Correr en el SQL editor de Supabase. Sin esta tabla la pestaña funciona, pero guarda solo en el navegador de cada persona.
create table if not exists espumado_mai_estado (
  id integer primary key check (id = 1),
  datos jsonb not null,
  actualizado_por text,
  updated_at timestamptz not null default now()
);
alter table espumado_mai_estado enable row level security;  -- default-deny, acceso solo vía /api
grant select, insert, update, delete on public.espumado_mai_estado to service_role;  -- sin esto, "permission denied"
