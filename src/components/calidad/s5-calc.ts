import { semaforo, type Semaforo } from './sgc-calc';

export type TipoAuditoria = 'interior' | 'exterior';
/** 1 = Selección (Clasificar), 2 = Orden, 3 = Limpieza. */
export type NumS = 1 | 2 | 3;
export type Puntaje = number | 'na';

export interface Auditoria {
  id: string;
  tipo: TipoAuditoria;
  area: string;
  fecha: string; // YYYY-MM-DD
  auditor: string;
  responsable: string;
  /** Ítem → 1..5 o 'na'. Un ítem ausente = todavía sin evaluar. */
  puntajes: Record<string, Puntaje>;
  /** % cargado a mano cuando no hay detalle por ítem (puntajes vacío). */
  manual: number | null;
  observaciones: string;
}
export interface S5Guardado {
  disponible: boolean;
  auditorias: Auditoria[];
}

export const NOMBRE_S: Record<NumS, { corto: string; nombre: string; hint: string }> = {
  1: { corto: '1S', nombre: 'Selección', hint: '1S · Seleccionar: sacar lo que no hace falta y dejar solo lo necesario' },
  2: { corto: '2S', nombre: 'Orden', hint: '2S · Ordenar: un lugar para cada cosa, identificado y demarcado' },
  3: { corto: '3S', nombre: 'Limpieza', hint: '3S · Limpiar: estado de pisos, paredes, máquinas y elementos de limpieza' },
};

export interface ItemS5 {
  id: string;
  s: NumS;
  grupo: string;
  texto: string;
}
const it = (id: string, s: NumS, grupo: string, texto: string): ItemS5 => ({ id, s, grupo, texto });

/** Planilla de evaluación interior (22 ítems: 8 de Selección, 7 de Orden y 7 de Limpieza → 110 puntos máximo). */
export const ITEMS_INTERIOR: ItemS5[] = [
  it('i1', 1, 'Generales', '¿Todas las máquinas y equipos son necesarios? ¿Están operables?'),
  it('i2', 1, 'Generales', '¿Hay materiales obsoletos o productos innecesarios? ¿Son descartables?'),
  it('i3', 1, 'Generales', '¿Hay documentación compartida en el sector? ¿Se utiliza con frecuencia?'),
  it('i4', 1, 'Generales', '¿Se encuentran elementos que debieran pertenecer a otro sector?'),
  it('i5', 1, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura (restos de comida, papeles) en el piso y pasillos de tránsito?'),
  it('i6', 1, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura sobre los equipos o mesa de trabajo?'),
  it('i7', 1, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura en armarios y estanterías?'),
  it('i8', 1, 'Puesto', '¿Hay materiales, materia prima y/o insumos en las cantidades necesarias?'),
  it('i9', 2, 'Generales', '¿Están ordenados los cables y las mangueras?'),
  it('i10', 2, 'Generales', '¿Es fácil identificar y ubicar los elementos de seguridad?'),
  it('i11', 2, 'Generales', '¿Hay objetos sobre armarios y equipos?'),
  it('i12', 2, 'Generales', '¿Están definidas las ubicaciones de máquinas y existen sectorizaciones?'),
  it('i13', 2, 'Puesto', '¿Cómo es la localización de herramientas, materiales y equipos?'),
  it('i14', 2, 'Puesto', '¿Hay lugares específicos para archivo, papelería, registros y documentación?'),
  it('i15', 2, 'Puesto', '¿Los sectores, máquinas e instalaciones (cañerías, paredes, mesas, armarios, tableros, carteles, cestos) están identificados, ubicados, demarcados y señalizados?'),
  it('i16', 3, 'Generales', 'Estado de techos, paredes y pisos. Elementos de limpieza.'),
  it('i17', 3, 'Generales', 'Estado de máquinas y equipos.'),
  it('i18', 3, 'Generales', '¿Están ordenados los elementos de limpieza?'),
  it('i19', 3, 'Generales', '¿Están identificados los desperdicios y el scrap?'),
  it('i20', 3, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura (restos de comida, papeles) en el piso?'),
  it('i21', 3, 'Puesto', '¿Cuál es el grado de limpieza de los sectores comunes?'),
  it('i22', 3, 'Puesto', 'Estado de armarios, estanterías, mesas, sillas y herramientas.'),
];

/** Planilla de auditoría exterior (10 ítems → 50 puntos máximo por sector y semana). */
export const ITEMS_EXTERIOR: ItemS5[] = [
  it('e1', 1, 'Selección', '¿Hay elementos innecesarios por el predio (pallets rotos, chatarra, basura)?'),
  it('e2', 1, 'Selección', '¿Hay elementos que pertenecen al sector productivo a la intemperie?'),
  it('e3', 2, 'Orden', '¿Hay un lugar para cada cosa y están identificadas?'),
  it('e4', 2, 'Orden', 'Los caminos de circulación de vehículos, ¿están libres y señalizados?'),
  it('e5', 3, 'Limpieza', 'Limpieza de paredes y portones que dan al exterior (20 portones)'),
  it('e6', 3, 'Limpieza', 'Condiciones edilicias de paredes y portones que dan al exterior'),
  it('e7', 3, 'Limpieza', 'Luminarias'),
  it('e8', 3, 'Limpieza', 'Estado de máquinas y equipos de limpieza para exteriores'),
  it('e9', 3, 'Limpieza', 'Situación de malezas'),
  it('e10', 3, 'Limpieza', 'Situación de desagües'),
];
export const ITEMS: Record<TipoAuditoria, ItemS5[]> = { interior: ITEMS_INTERIOR, exterior: ITEMS_EXTERIOR };

/** Áreas de planta que se auditan por dentro (los nombres de la hoja "SEGUIMIENTO POR ÁREAS"). */
export const AREAS_INTERIOR = [
  'Almacén',
  'Depósito de block espumas',
  'Área producción espumado',
  'Área carpintería',
  'Tendido - armado',
  'Corte de poliéter living',
  'Living mesas de trabajo (costureras + líneas)',
  'Corte de poliéter colchones',
  'Armado de bandas - remallado',
  'Matelaseadoras + peladora',
  'Mesas de trabajo colchones + embaladora',
  'Depósito de materia prima de colchones',
  'Depósito producto terminado',
  'Carga de mercadería Logística',
];
/** Sectores del predio que se auditan por fuera; el área "Exterior" del seguimiento es el promedio de todos. */
export const SECTORES_EXTERIOR = ['Norte', 'Este', 'Oeste', 'Sur', 'Carga de camiones'];
export const AREA_EXTERIOR = 'Exterior';

export const ESCALA = [
  { v: 1, hint: '1 · Muy mal' },
  { v: 2, hint: '2 · Mal' },
  { v: 3, hint: '3 · Regular' },
  { v: 4, hint: '4 · Bien' },
  { v: 5, hint: '5 · Excelente' },
];

// ---------- cálculo ----------

export interface ResultadoAuditoria {
  /** null = no se evaluó ningún ítem y tampoco hay % manual. */
  pct: number | null;
  porS: Record<NumS, number | null>;
  evaluados: number;
  total: number;
  /** Hubo detalle por ítem (si no, el % salió de la carga manual). */
  detalle: boolean;
}

const pctDe = (vals: number[]) => (vals.length ? (vals.reduce((a, b) => a + b, 0) / (5 * vals.length)) * 100 : null);

/** % = puntos obtenidos / (5 × ítems evaluados). Los "No aplica" y los ítems sin cargar no suman ni restan. */
export function calcAuditoria(a: Pick<Auditoria, 'tipo' | 'puntajes' | 'manual'>): ResultadoAuditoria {
  const items = ITEMS[a.tipo];
  const vals: number[] = [];
  const porS: Record<NumS, number[]> = { 1: [], 2: [], 3: [] };
  for (const i of items) {
    const p = a.puntajes[i.id];
    if (typeof p === 'number' && p >= 1 && p <= 5) {
      vals.push(p);
      porS[i.s].push(p);
    }
  }
  if (!vals.length)
    return { pct: a.manual, porS: { 1: null, 2: null, 3: null }, evaluados: 0, total: items.length, detalle: false };
  return { pct: pctDe(vals), porS: { 1: pctDe(porS[1]), 2: pctDe(porS[2]), 3: pctDe(porS[3]) }, evaluados: vals.length, total: items.length, detalle: true };
}

export const mesDe = (fecha: string) => fecha.slice(0, 7);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function nombreMes(mes: string, largo = false): string {
  const [y = 0, m = 1] = mes.split('-').map(Number);
  return largo ? `${MESES[m - 1]} ${y}` : `${MESES[m - 1]} ${String(y).slice(2)}`;
}

export interface PuntoArea {
  pct: number | null;
  porS: Record<NumS, number | null>;
  /** Auditorías que alimentan el valor (el Exterior junta varios sectores). */
  auditorias: Auditoria[];
}
export interface Seguimiento {
  meses: string[];
  /** área → mes → valor del mes. */
  filas: { area: string; tipo: TipoAuditoria; meses: Record<string, PuntoArea> }[];
  /** mes → promedio de todas las áreas auditadas ese mes. */
  promedios: Record<string, number | null>;
}

const prom = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/**
 * Arma el seguimiento (la hoja "SEGUIMIENTO POR ÁREAS") a partir de las auditorías cargadas:
 * por área y mes vale la última auditoría del mes; el Exterior es el promedio de la última de cada sector.
 */
export function armarSeguimiento(auditorias: Auditoria[]): Seguimiento {
  const meses = [...new Set(auditorias.map((a) => mesDe(a.fecha)))].sort();
  const ultima = (xs: Auditoria[]) => xs.reduce((m, a) => (a.fecha >= m.fecha ? a : m));
  const filas: Seguimiento['filas'] = [];
  const nombresInt = [...new Set([...AREAS_INTERIOR, ...auditorias.filter((a) => a.tipo === 'interior').map((a) => a.area)])];
  for (const area of nombresInt) {
    const mm: Record<string, PuntoArea> = {};
    for (const mes of meses) {
      const delMes = auditorias.filter((a) => a.tipo === 'interior' && a.area === area && mesDe(a.fecha) === mes);
      if (!delMes.length) continue;
      const u = ultima(delMes);
      const r = calcAuditoria(u);
      mm[mes] = { pct: r.pct, porS: r.porS, auditorias: [u] };
    }
    filas.push({ area, tipo: 'interior', meses: mm });
  }
  const mmExt: Record<string, PuntoArea> = {};
  for (const mes of meses) {
    const delMes = auditorias.filter((a) => a.tipo === 'exterior' && mesDe(a.fecha) === mes);
    if (!delMes.length) continue;
    const porSector = [...new Set(delMes.map((a) => a.area))].map((s) => ultima(delMes.filter((a) => a.area === s)));
    const rs = porSector.map(calcAuditoria);
    mmExt[mes] = {
      pct: prom(rs.map((r) => r.pct)),
      porS: { 1: prom(rs.map((r) => r.porS[1])), 2: prom(rs.map((r) => r.porS[2])), 3: prom(rs.map((r) => r.porS[3])) },
      auditorias: porSector,
    };
  }
  filas.push({ area: AREA_EXTERIOR, tipo: 'exterior', meses: mmExt });
  const promedios: Record<string, number | null> = {};
  for (const mes of meses) promedios[mes] = prom(filas.map((f) => f.meses[mes]?.pct ?? null));
  return { meses, filas: filas.filter((f) => Object.keys(f.meses).length), promedios };
}

export { semaforo };
export type { Semaforo };

export function nuevoIdLocal(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `a${Date.now()}${Math.random().toString(16).slice(2)}`;
}

/** % con 2 decimales y coma, como en la planilla: 53,50%. */
export const fmtPct2 = (p: number | null | undefined) =>
  p == null ? '—' : `${p.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
