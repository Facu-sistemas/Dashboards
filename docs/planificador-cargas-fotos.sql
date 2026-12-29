-- Logística > Planificador de cargas: foto del plan al inicio (7 h) y al cierre (23 h) de cada día.
-- Correr una vez en el SQL Editor de Supabase. Sin esta tabla el planificador funciona igual, pero no guarda historial.
-- Una foto guardada no se pisa: el plan original de cada día queda como estaba.
create table if not exists public.planificador_cargas_fotos (
  fecha date not null,
  momento text not null check (momento in ('inicio', 'cierre')),
  datos jsonb not null,
  creado_en timestamptz not null default now(),
  primary key (fecha, momento)
);
alter table public.planificador_cargas_fotos enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe.
grant select, insert on public.planificador_cargas_fotos to service_role;
