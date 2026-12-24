-- Kanban · niveles operativos aprobados (PENDIENTE, no se usa todavía en la web).
-- Los niveles que muestra la web son PROPUESTOS (percentil 95 de la demanda pedida de 90 días, reposición L supuesta).
-- Cuando Planificación los apruebe, se guardan acá con su fecha de corte y quién los aprobó; el desvío económico y el gráfico pasarían a leer estos.
-- Correr en el SQL Editor de Supabase. No toca nada de Odoo.

create table if not exists public.kanban_niveles_aprobados (
  id bigint generated always as identity primary key,
  producto_id integer not null,              -- product.product.id de Odoo
  producto text not null,                    -- nombre al momento de aprobar (auditoría)
  corte date not null,                       -- fecha de corte con la que se calcularon
  lead_dias numeric not null,                -- L de reposición aprobado
  lead_origen text not null,                 -- de dónde sale (medido, supuesto, validado por Planificación)
  seguridad integer not null,
  punto_pedido integer not null,
  maximo integer not null,
  aprobado_por text not null,
  aprobado_en timestamptz not null default now(),
  vigente boolean not null default true,     -- el último aprobado de cada producto; los anteriores quedan de historial
  observaciones text
);

create index if not exists kanban_niveles_aprobados_producto_idx on public.kanban_niveles_aprobados (producto_id, vigente);

alter table public.kanban_niveles_aprobados enable row level security;
-- La web lee y escribe con la service_role (como el resto de las tablas); sin políticas para el rol anon.
grant select, insert, update on public.kanban_niveles_aprobados to service_role;
grant usage, select on sequence public.kanban_niveles_aprobados_id_seq to service_role;
