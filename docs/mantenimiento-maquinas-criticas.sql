-- Planta > Mantenimiento: máquinas críticas (las que entran en el indicador de horas de parada ÷ horas disponibles).
-- Correr una vez en el SQL Editor de Supabase. Es seguro repetirlo.
-- Sin esta tabla la pestaña sigue funcionando, pero avisa que no se pueden guardar las máquinas críticas.
create table if not exists public.mantenimiento_maquinas_criticas (
  equipo_id integer primary key,            -- id en maintenance.equipment de Odoo
  equipo_nombre text not null,              -- nombre al momento de marcarla (referencia)
  sector text not null default '' check (char_length(sector) <= 120),
  actualizado_por text,
  updated_at timestamptz not null default now()
);
alter table public.mantenimiento_maquinas_criticas enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe; el permiso lo controla /api/mantenimiento-criticas.
-- Permiso para el rol del servidor: sin esto Supabase responde "permission denied" (42501) aunque la tabla exista.
grant all on public.mantenimiento_maquinas_criticas to service_role;

-- Para volver atrás (se pierde la lista de críticas):
-- drop table if exists public.mantenimiento_maquinas_criticas;
