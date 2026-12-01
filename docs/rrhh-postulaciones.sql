-- Postulaciones de "Trabajá con nosotros" (fronteraliving.com/trabaja-con-nosotros) → RRHH > Postulaciones.
-- Reemplaza al sistema viejo rrhh.fronteraliving.com. Correr una vez en el SQL editor de Supabase.
--
-- Solo el servidor del tablero (service role) lee y escribe: el formulario público manda a POST /api/postulaciones,
-- que valida y guarda. Nadie accede directo desde el navegador.

create table if not exists public.rrhh_postulaciones (
  id             uuid primary key default gen_random_uuid(),
  nombre         text not null,
  apellido       text not null,
  telefono       text not null,
  email          text,
  localidad      text not null,
  area           text not null,
  experiencia    text,
  cv_path        text,                 -- ruta dentro del bucket privado rrhh-cvs (null si no adjuntó)
  cv_nombre      text,                 -- nombre original del archivo
  cv_tipo        text,
  consentimiento_en timestamptz not null, -- cuándo aceptó el uso de sus datos (Ley 25.326)
  origen         text,                 -- sitio desde el que se envió
  estado         text not null default 'nueva' check (estado in ('nueva', 'vista', 'contactada', 'descartada')),
  nota           text,                 -- nota interna de RRHH
  revisado_por   text,
  revisado_en    timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists rrhh_postulaciones_created_idx on public.rrhh_postulaciones (created_at desc);

alter table public.rrhh_postulaciones enable row level security;
revoke all on public.rrhh_postulaciones from anon, authenticated;
grant all on public.rrhh_postulaciones to service_role;

-- Bucket privado para los CVs (sin políticas: solo la service role puede leer/escribir).
-- RRHH los abre con un link firmado que vence a los pocos minutos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'rrhh-cvs', 'rrhh-cvs', false, 5242880,
  array['application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/jpeg', 'image/png']
)
on conflict (id) do nothing;
