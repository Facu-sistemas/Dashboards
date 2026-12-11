import { ACTIVIDADES, FASES, type Accion, type AreaSgc, type EstadoItem, type Hallazgo, type ItemCheck, type MatrizSgc } from './sgc-types';

export type Semaforo = 'verde' | 'amarillo' | 'rojo' | 'gris';

/** Umbrales del semáforo de avance (en %). */
export const UMBRAL_VERDE = 80;
export const UMBRAL_AMARILLO = 50;

/**
 * Semáforo del tablero SGC ISO 9001: rojo hasta 84%, amarillo de 85% a 89%, verde desde 90%.
 * (5S y el resto siguen con UMBRAL_VERDE / UMBRAL_AMARILLO de arriba.)
 */
export const SGC_UMBRAL_VERDE = 90;
export const SGC_UMBRAL_AMARILLO = 85;

export function semaforoSgc(pct: number | null): Semaforo {
  if (pct === null) return 'gris';
  if (pct >= SGC_UMBRAL_VERDE) return 'verde';
  if (pct >= SGC_UMBRAL_AMARILLO) return 'amarillo';
  return 'rojo';
}

export function semaforo(pct: number | null): Semaforo {
  if (pct === null) return 'gris';
  if (pct >= UMBRAL_VERDE) return 'verde';
  if (pct >= UMBRAL_AMARILLO) return 'amarillo';
  return 'rojo';
}

/** Puntos que suma cada estado. "No aplica" no cuenta; "sin cargar" y "a revisar" cuentan como pendientes. */
export function puntos(e: EstadoItem | null | undefined): number | null {
  if (e === 'na') return null;
  if (e === 'terminado') return 1;
  if (e === 'en_proceso') return 0.5;
  return 0;
}

export const ESTADO_ITEM: Record<EstadoItem, { label: string; hint: string }> = {
  terminado: { label: 'Terminado', hint: 'Suma 100%' },
  en_proceso: { label: 'En proceso', hint: 'Suma 50%' },
  pendiente: { label: 'Pendiente', hint: 'Suma 0%' },
  revisar: { label: 'A revisar', hint: 'Hay que verificarlo. Suma 0% hasta definirlo' },
  na: { label: 'No aplica', hint: 'No cuenta para el avance del área' },
};

export interface AvanceArea {
  area: AreaSgc;
  /** null = el área no tiene nada cargado todavía. */
  pct: number | null;
  porFase: { fase: (typeof FASES)[number]; pct: number | null; aplicables: number }[];
  terminadas: number;
  enProceso: number;
  pendientes: number;
  revisar: number;
  sinCargar: number;
  aplicables: number;
}

export function avanceArea(area: AreaSgc): AvanceArea {
  let terminadas = 0, enProceso = 0, pendientes = 0, revisar = 0, sinCargar = 0, aplicables = 0, cargadas = 0;
  for (const a of ACTIVIDADES) {
    const e = area.estados[a.id] ?? null;
    if (e !== null) cargadas++;
    if (e === 'na') continue;
    aplicables++;
    if (e === 'terminado') terminadas++;
    else if (e === 'en_proceso') enProceso++;
    else if (e === 'pendiente') pendientes++;
    else if (e === 'revisar') revisar++;
    else sinCargar++;
  }
  const porFase = FASES.map((fase) => {
    const vals = ACTIVIDADES.filter((a) => a.fase === fase.id)
      .map((a) => puntos(area.estados[a.id]))
      .filter((p): p is number => p !== null);
    return { fase, pct: vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length) * 100 : null, aplicables: vals.length };
  });
  // Promedio ponderado por fase; si una fase entera no aplica, su peso se reparte entre las demás.
  const conDatos = porFase.filter((f) => f.pct !== null);
  const pesoTotal = conDatos.reduce((s, f) => s + f.fase.peso, 0);
  const pct = cargadas === 0 || pesoTotal === 0 ? null : conDatos.reduce((s, f) => s + f.pct! * f.fase.peso, 0) / pesoTotal;
  return { area, pct, porFase, terminadas, enProceso, pendientes, revisar, sinCargar, aplicables };
}

export interface AvanceActividad {
  actividad: (typeof ACTIVIDADES)[number];
  pct: number | null;
  terminadas: number;
  aplicables: number;
}

export interface ResumenMatriz {
  areas: AvanceArea[];
  actividades: AvanceActividad[];
  /** Promedio simple de las áreas con algo cargado. */
  total: number | null;
  conDatos: number;
}

export function resumenMatriz(m: MatrizSgc): ResumenMatriz {
  const areas = m.areas.map(avanceArea);
  const conPct = areas.filter((a) => a.pct !== null);
  const total = conPct.length ? conPct.reduce((s, a) => s + a.pct!, 0) / conPct.length : null;
  const cargadas = m.areas.filter((a) => Object.values(a.estados).some((e) => e));
  const actividades = ACTIVIDADES.map((actividad) => {
    const vals = cargadas.map((a) => puntos(a.estados[actividad.id])).filter((p): p is number => p !== null);
    return {
      actividad,
      pct: vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length) * 100 : null,
      terminadas: vals.filter((v) => v === 1).length,
      aplicables: vals.length,
    };
  });
  return { areas, actividades, total, conDatos: conPct.length };
}

export function avanceChecklist(items: ItemCheck[]): number | null {
  const vals = items.filter((i) => i.estado !== null).map((i) => puntos(i.estado)).filter((p): p is number => p !== null);
  return vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length) * 100 : null;
}

// ---------- fechas ----------

export function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function mesActual(): string {
  return hoyIso().slice(0, 7);
}
export function diasEntre(desdeIso: string, hastaIso: string): number {
  return Math.round((Date.parse(hastaIso) - Date.parse(desdeIso)) / 864e5);
}
export function fmtFecha(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y!.slice(2)}`;
}
/** % con 2 decimales y coma: 53,50%. */
export const fmtPct = (p: number | null) =>
  p === null ? '—' : `${p.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

// ---------- acciones ----------

export type SituacionAccion = 'finalizada' | 'vencida' | 'por_vencer' | 'en_curso' | 'sin_fecha' | 'antigua';

/**
 * Acciones no finalizadas con fecha comprometida antes de este día: son minutas heredadas de la planilla
 * (2024-2025) que nadie cerró. Se apartan como "antiguas" para que no inflen Abiertas ni Vencidas.
 */
export const CORTE_ACCIONES_ANTIGUAS = '2026-01-01';

export function situacionAccion(a: Accion, hoy = hoyIso()): { sit: SituacionAccion; sem: Semaforo; texto: string } {
  if (a.estado === 'finalizado') return { sit: 'finalizada', sem: 'verde', texto: 'Finalizada' };
  if (a.fechaCompromiso) {
    const d = diasEntre(hoy, a.fechaCompromiso);
    if (a.fechaCompromiso < CORTE_ACCIONES_ANTIGUAS)
      return { sit: 'antigua', sem: 'gris', texto: `Antigua · vencida hace ${-d} días` };
    if (d < 0) return { sit: 'vencida', sem: 'rojo', texto: `Vencida hace ${-d} ${-d === 1 ? 'día' : 'días'}` };
    if (d <= 7) return { sit: 'por_vencer', sem: 'amarillo', texto: d === 0 ? 'Vence hoy' : `Vence en ${d} ${d === 1 ? 'día' : 'días'}` };
    return { sit: 'en_curso', sem: a.estado === 'en_proceso' ? 'amarillo' : 'gris', texto: `Faltan ${d} días` };
  }
  return { sit: 'sin_fecha', sem: a.estado === 'en_proceso' ? 'amarillo' : 'gris', texto: a.frecuencia ? `Recurrente: ${a.frecuencia}` : 'Sin fecha comprometida' };
}

// ---------- hallazgos ----------

export const TIPO_HALLAZGO = {
  nc: { label: 'No conformidad', corto: 'NC' },
  obs: { label: 'Observación', corto: 'OBS' },
  om: { label: 'Oportunidad de mejora', corto: 'OM' },
} as const;

export const ESTADO_HALLAZGO = {
  sin_tratamiento: { label: 'Sin tratamiento', sem: 'rojo' as Semaforo },
  en_proceso: { label: 'En proceso', sem: 'amarillo' as Semaforo },
  finalizado: { label: 'Finalizado', sem: 'verde' as Semaforo },
};

export const ESFUERZO = {
  ganancia_rapida: { label: 'Ganancia rápida', hint: 'Impacto alto, esfuerzo bajo: atender primero.' },
  oportunidad: { label: 'Oportunidad', hint: 'Impacto alto, esfuerzo alto: planificar en detalle y ejecutar rápido (MVP).' },
  menor_ganancia: { label: 'Menor ganancia', hint: 'Impacto bajo, esfuerzo bajo: prioridad baja.' },
  descartar: { label: 'Descartar', hint: 'Impacto bajo, esfuerzo alto: conviene evitarlas.' },
} as const;

export const EFICACIA = {
  satisfactoria: { label: 'Eficaz', sem: 'verde' as Semaforo, hint: 'Eficacia de las acciones: satisfactoria' },
  en_proceso: { label: 'Eficacia en evaluación', sem: 'amarillo' as Semaforo, hint: 'Todavía se está evaluando si las acciones funcionaron' },
  no_satisfactoria: { label: 'No eficaz', sem: 'rojo' as Semaforo, hint: 'Las acciones tomadas no resolvieron el desvío' },
};

/** Prioridad para ordenar: NC abiertas sin tratamiento primero. */
export function prioridadHallazgo(h: Hallazgo): number {
  const est = h.estado === 'sin_tratamiento' ? 0 : h.estado === 'en_proceso' ? 10 : 20;
  const tipo = h.tipo === 'nc' ? 0 : h.tipo === 'obs' ? 1 : 2;
  const esf = h.esfuerzo === 'ganancia_rapida' ? 0 : h.esfuerzo === 'oportunidad' ? 1 : 2;
  return est * 100 + tipo * 10 + esf;
}

export function nuevoId(prefijo: string): string {
  return `${prefijo}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
