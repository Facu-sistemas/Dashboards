-- Productividad: horas fichadas de los meses ANTERIORES al reloj (las fichadas por puesto en Odoo existen desde noviembre 2026).
-- Se cargan a mano desde el reporte que completaba RRHH, una fila por mes y sector. Correr una vez en el SQL Editor de Supabase.
create table if not exists public.productividad_horas_historicas (
  mes text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  sector text not null check (sector in ('living', 'colchones', 'apoyo')),
  horas numeric not null check (horas >= 0),
  nota text,
  actualizado_por text,
  updated_at timestamptz not null default now(),
  primary key (mes, sector)
);
alter table public.productividad_horas_historicas enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe; el permiso lo controla /api/productividad-historicas.
grant all on public.productividad_horas_historicas to service_role;
