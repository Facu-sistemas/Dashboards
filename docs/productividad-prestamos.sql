-- Foto diaria de los préstamos Living <-> Colchones de «Líneas y dotación», para la Productividad.
-- Correr una vez en el SQL Editor de Supabase. Sin estas tablas la Productividad sigue igual que antes (sin préstamos) y avisa.
-- fotos: un registro por día en que se tomó la foto (distingue «nadie prestado» de «ese día no hay foto»).
create table if not exists public.productividad_prestamos_fotos (
  dia date primary key,
  tomada_por text,
  tomada_at timestamptz not null default now()
);
-- prestamos: quién trabajó ese día en una línea de OTRA área (día completo; dotación no guarda horas).
create table if not exists public.productividad_prestamos (
  dia date not null,
  empleado_id integer not null,
  nombre text not null,
  origen text not null check (origen in ('living', 'colchones')),
  destino text not null check (destino in ('living', 'colchones')),
  linea text,
  puesto text,
  tipo text not null default 'titular' check (tipo in ('titular', 'cobertura')),
  primary key (dia, empleado_id)
);
create index if not exists productividad_prestamos_dia_idx on public.productividad_prestamos (dia);
alter table public.productividad_prestamos_fotos enable row level security;
alter table public.productividad_prestamos enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe.
-- Permiso para el rol del servidor: sin esto Supabase responde "permission denied" (42501) aunque la tabla exista.
grant all on public.productividad_prestamos_fotos to service_role;
grant all on public.productividad_prestamos to service_role;

-- ROLLBACK (borra las fotos guardadas; la Productividad vuelve a calcular sin préstamos):
-- drop table if exists public.productividad_prestamos;
-- drop table if exists public.productividad_prestamos_fotos;
