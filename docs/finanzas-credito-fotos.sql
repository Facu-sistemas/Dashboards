-- Fotos ("Congelar datos") de Finanzas > Riesgo de crédito.
-- La cartera vencida y la exposición cambian todos los días (se cobra una factura y el número se mueve), así que cada
-- vez que Andy aprieta "Congelar datos" se guarda el estado de ese día para armar el histórico semana a semana.
-- Una foto por día: si se congela dos veces el mismo día, la segunda reemplaza a la primera.
create table if not exists public.finanzas_credito_fotos (
  fecha date primary key,
  datos jsonb not null,
  creado_por text,
  created_at timestamptz not null default now()
);
alter table public.finanzas_credito_fotos enable row level security;
-- Sin policies: solo el servidor (service role) lee y escribe.
-- Si el servidor responde "permission denied for table finanzas_credito_fotos", falta darle permiso al rol del servidor:
grant all on public.finanzas_credito_fotos to service_role;
