-- Tablero "5S" (orden y limpieza) en Gestión de Calidad.
-- Una fila por auditoría (interior = un área de planta; exterior = un sector del predio).
-- puntajes: { "i1": 1..5 | "na", ... } (ítems de la planilla). manual: % cargado a mano cuando no hay detalle por ítem.
-- Correr una sola vez en el SQL editor de Supabase. Al final carga los datos de la planilla de noviembre 2026.

create table if not exists calidad_5s_auditorias (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('interior', 'exterior')),
  area text not null,
  fecha date not null,
  auditor text not null default '',
  responsable text not null default '',
  puntajes jsonb not null default '{}'::jsonb,
  manual numeric check (manual is null or (manual >= 0 and manual <= 100)),
  observaciones text not null default '',
  creado_por text,
  updated_at timestamptz not null default now()
);

create index if not exists calidad_5s_auditorias_fecha_idx on calidad_5s_auditorias (fecha desc);

alter table calidad_5s_auditorias enable row level security;  -- default-deny: solo se accede vía /api/calidad-5s
grant select, insert, update, delete on public.calidad_5s_auditorias to service_role;

-- Datos iniciales (solo si la tabla está vacía)
insert into calidad_5s_auditorias (tipo, area, fecha, auditor, responsable, puntajes, manual, observaciones, creado_por)
select tipo, area, fecha::date, auditor, responsable, puntajes, manual::numeric, observaciones, creado_por from (values
('interior', 'Área carpintería', '2026-11-19', 'Ostertag, Clemente', '', '{"i1":5,"i2":2,"i3":4,"i4":5,"i5":4,"i6":2,"i7":1,"i8":1,"i9":2,"i10":5,"i11":4,"i12":4,"i13":4,"i14":5,"i15":3,"i16":2,"i17":3,"i18":2,"i19":2,"i20":2,"i21":3,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Tendido - armado', '2026-11-19', 'Ostertag, Vaudagna', '', '{"i1":5,"i2":2,"i3":3,"i4":5,"i5":3,"i6":2,"i7":2,"i8":2,"i9":3,"i10":5,"i11":2,"i12":5,"i13":5,"i14":3,"i15":2,"i16":2,"i17":5,"i18":3,"i19":2,"i20":4,"i21":2,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Área producción espumado', '2026-11-20', 'Ostertag', '', '{"i1":3,"i2":1,"i3":4,"i4":5,"i5":4,"i6":2,"i7":1,"i8":3,"i9":3,"i10":5,"i11":1,"i12":5,"i13":2,"i14":3,"i15":3,"i16":2,"i17":3,"i18":4,"i19":3,"i20":3,"i21":2,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Living mesas de trabajo (costureras + líneas)', '2026-11-20', 'Ostertag', '', '{"i1":5,"i2":2,"i3":2,"i4":1,"i5":3,"i6":3,"i7":1,"i8":1,"i9":4,"i10":2,"i11":1,"i12":3,"i13":4,"i14":5,"i15":2,"i16":2,"i17":2,"i18":2,"i19":2,"i20":4,"i21":3,"i22":4}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Mesas de trabajo colchones + embaladora', '2026-11-25', 'Ostertag', '', '{"i1":2,"i2":1,"i3":2,"i4":2,"i5":1,"i6":1,"i7":1,"i8":1,"i9":1,"i10":3,"i11":1,"i12":2,"i13":2,"i14":2,"i15":2,"i16":2,"i17":1,"i18":4,"i19":3,"i20":1,"i21":3,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Corte de poliéter colchones', '2026-11-25', 'Ostertag', '', '{"i1":5,"i2":3,"i3":4,"i4":4,"i5":2,"i6":1,"i7":1,"i8":2,"i9":4,"i10":2,"i11":2,"i12":3,"i13":2,"i14":3,"i15":3,"i16":1,"i17":3,"i18":3,"i19":3,"i20":3,"i21":3,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Matelaseadoras + peladora', '2026-11-25', 'Ostertag', '', '{"i1":5,"i2":3,"i3":4,"i4":5,"i5":4,"i6":5,"i7":3,"i8":4,"i9":3,"i10":5,"i11":3,"i12":4,"i13":3,"i14":2,"i15":3,"i16":2,"i17":4,"i18":4,"i19":4,"i20":3,"i21":3,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Corte de poliéter living', '2026-11-25', 'Ostertag', '', '{"i1":5,"i2":4,"i3":5,"i4":5,"i5":3,"i6":5,"i7":3,"i8":3,"i9":4,"i10":5,"i11":2,"i12":5,"i13":4,"i14":4,"i15":3,"i16":5,"i17":4,"i18":5,"i19":5,"i20":4,"i21":4,"i22":2}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Depósito producto terminado', '2026-11-26', 'Ostertag', '', '{"i1":5,"i2":3,"i3":5,"i4":5,"i5":3,"i6":2,"i7":3,"i8":2,"i9":4,"i10":5,"i11":3,"i12":4,"i13":2,"i14":5,"i15":2,"i16":2,"i17":4,"i18":2,"i19":3,"i20":3,"i21":3,"i22":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Almacén', '2026-11-26', 'Ostertag', '', '{"i1":1,"i2":3,"i3":4,"i4":1,"i5":3,"i6":2,"i7":1,"i8":1,"i9":4,"i10":5,"i11":2,"i12":"na","i13":3,"i14":3,"i15":1,"i16":2,"i17":2,"i18":2,"i19":1,"i20":1,"i21":1,"i22":1}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('exterior', 'Norte', '2026-11-26', '', '', '{"e1":3,"e2":1,"e3":2,"e4":3,"e5":3,"e6":3,"e7":5,"e8":3,"e9":3,"e10":1}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('exterior', 'Este', '2026-11-26', '', '', '{"e1":3,"e2":1,"e3":2,"e4":2,"e5":3,"e6":3,"e7":5,"e8":3,"e9":3,"e10":3}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('exterior', 'Oeste', '2026-11-26', '', '', '{"e1":3,"e2":2,"e3":3,"e4":4,"e5":4,"e6":3,"e7":5,"e8":3,"e9":3,"e10":1}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('exterior', 'Sur', '2026-11-26', '', '', '{"e1":1,"e2":3,"e3":1,"e4":2,"e5":4,"e6":4,"e7":5,"e8":3,"e9":3,"e10":1}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('exterior', 'Carga de camiones', '2026-11-26', '', '', '{"e1":3,"e2":2,"e3":3,"e4":4,"e5":4,"e6":4,"e7":5,"e8":5,"e9":4,"e10":"na"}'::jsonb, null, 'Cargado de la planilla 5S 11-2026', 'dev'),
('interior', 'Depósito de block espumas', '2026-11-26', '', '', '{}'::jsonb, 56.67, 'Solo el % (hoja SEGUIMIENTO POR ÁREAS del 1/11)', 'dev'),
('interior', 'Armado de bandas - remallado', '2026-11-26', '', '', '{}'::jsonb, 24.15, 'Solo el % (hoja SEGUIMIENTO POR ÁREAS del 1/11)', 'dev'),
('interior', 'Depósito de materia prima de colchones', '2026-11-26', '', '', '{}'::jsonb, 24.15, 'Solo el % (hoja SEGUIMIENTO POR ÁREAS del 1/11)', 'dev'),
('interior', 'Carga de mercadería Logística', '2026-11-26', '', '', '{}'::jsonb, 56, 'Solo el % (hoja SEGUIMIENTO POR ÁREAS del 1/11)', 'dev')
) as v(tipo, area, fecha, auditor, responsable, puntajes, manual, observaciones, creado_por)
where not exists (select 1 from calidad_5s_auditorias);
