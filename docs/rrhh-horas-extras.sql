-- RRHH > Horas extras: excepciones por legajo y "a pagar" por persona y quincena.
-- Correr una vez en el SQL editor de Supabase. Ver src/lib/supabase/rrhh-horas-extras.ts y docs/Plan_tab_horas_extras_para_Facu.md (parte C).
-- No toca Odoo.

-- Tabla 1: atributo del legajo. RRHH la edita desde la pestaña cuando cambia (no por quincena).
create table if not exists public.rrhh_horas_extras_excepciones (
  empleado_id integer primary key,              -- hr.employee.id
  tipo text not null check (tipo in ('no_cobra', 'solo_sabados')),
  motivo text,
  cargado_por text not null,
  cargado_en timestamptz not null default now()
);
alter table public.rrhh_horas_extras_excepciones enable row level security;
revoke all on public.rrhh_horas_extras_excepciones from anon, authenticated;
grant all on public.rrhh_horas_extras_excepciones to service_role;

-- Tabla 2: ajuste de "a pagar". Solo hay fila cuando RRHH ajusta; sin fila, a pagar = calculado.
create table if not exists public.rrhh_horas_extras_pago (
  desde date not null,
  hasta date not null,
  empleado_id integer not null,                 -- hr.employee.id
  a_pagar numeric(5,1) not null check (a_pagar >= 0),
  calculado_al_guardar numeric(6,2) not null,
  motivo text not null,
  cargado_por text not null,
  cargado_en timestamptz not null default now(),
  primary key (desde, hasta, empleado_id)
);
alter table public.rrhh_horas_extras_pago enable row level security;
revoke all on public.rrhh_horas_extras_pago from anon, authenticated;
grant all on public.rrhh_horas_extras_pago to service_role;
