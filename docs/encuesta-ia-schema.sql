-- Encuesta de uso de IA en la oficina (tab Test > Encuesta IA).
-- Correr una vez en el SQL editor de Supabase. Una fila por empleado de Odoo (hr.employee):
-- si se lo vuelve a encuestar, se pisa su respuesta anterior.
create table if not exists public.encuesta_ia (
  empleado_id      integer primary key,          -- hr.employee.id en Odoo
  empleado_nombre  text not null,
  departamento     text,
  respuestas       jsonb not null,
  encuestador      text,                          -- usuario del tablero que cargó la encuesta
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Solo la usa el server con la service role; nadie más la lee ni la escribe.
alter table public.encuesta_ia enable row level security;
