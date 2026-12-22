-- Plan de acción del Tablero central: agrega quién se encarga de cada acción (nombre de un empleado de Odoo o texto libre).
-- Correr una vez en el SQL Editor de Supabase. Es seguro repetirlo.
-- Mientras no esté, el panel sigue funcionando, pero no deja guardar acciones con responsable.
alter table public.tablero_central_acciones add column if not exists responsable text check (responsable is null or char_length(responsable) <= 120);

-- Para volver atrás (se pierden los responsables cargados):
-- alter table public.tablero_central_acciones drop column if exists responsable;
