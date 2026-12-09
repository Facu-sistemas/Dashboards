-- M3 de la devolución de la EXPORTA: RRHH > Planilla suma dos ajustes por persona (presentismo y horas normales) y un motivo en todos los ajustes.
-- Correr una vez en el SQL editor de Supabase. Es seguro repetirlo. No toca los valores ya cargados.

alter table public.rrhh_planilla_parametros add column if not exists motivo text;

-- Reemplaza el check de la columna `campo` (el original solo aceptaba totalHs, feriadosHs y viaticoDias).
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.rrhh_planilla_parametros'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%campo%'
  loop
    execute format('alter table public.rrhh_planilla_parametros drop constraint %I', c);
  end loop;
end $$;

alter table public.rrhh_planilla_parametros
  add constraint rrhh_planilla_parametros_campo_check
  check (campo in ('totalHs', 'feriadosHs', 'viaticoDias', 'presentismo', 'normalesHs'));
