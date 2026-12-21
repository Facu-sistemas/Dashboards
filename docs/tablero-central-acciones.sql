-- Plan de acción del Tablero central: acciones por indicador (texto + estado + fecha), compartidas entre todos los usuarios.
-- Correr una vez en el SQL Editor de Supabase. Sin esta tabla el panel avisa y deja ver solo la ficha técnica.
create table if not exists public.tablero_central_acciones (
  id uuid primary key default gen_random_uuid(),
  indicador_id text not null,
  texto text not null check (char_length(texto) between 1 and 1000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'terminada', 'cancelada')),
  fecha date,
  creado_por text,
  actualizado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tablero_central_acciones_indicador_idx on public.tablero_central_acciones (indicador_id);
alter table public.tablero_central_acciones enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe; el permiso lo controla /api/tablero-central-acciones.
-- Permiso para el rol del servidor: sin esto Supabase responde "permission denied" (42501) aunque la tabla exista.
grant all on public.tablero_central_acciones to service_role;
