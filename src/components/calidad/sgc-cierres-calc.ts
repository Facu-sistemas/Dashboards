import { ACTIVIDADES, type EstadoHallazgo, type EstadoItem, type Hallazgo, type ItemCheck, type MatrizSgc, type SgcDatos } from './sgc-types';
import { avanceArea, avanceChecklist, puntos, resumenMatriz, situacionAccion } from './sgc-calc';

/** Diferencia mínima (en puntos %) para decir que un área subió o bajó. */
const UMBRAL_PTS = 0.5;

export type Tendencia = 'subio' | 'bajo' | 'igual' | 'nueva' | 'quitada';

export interface CambioActividad {
  actividad: (typeof ACTIVIDADES)[number];
  antes: EstadoItem | null;
  ahora: EstadoItem | null;
  /** +1 mejoró, -1 empeoró, 0 cambió sin efecto en el avance (p. ej. pasó a "no aplica"). */
  sentido: 1 | -1 | 0;
}

export interface CambioArea {
  nombre: string;
  tendencia: Tendencia;
  antes: number | null;
  ahora: number | null;
  /** Puntos porcentuales (ahora − antes); null si el área es nueva o se quitó. */
  delta: number | null;
  cambios: CambioActividad[];
}

const clave = (nombre: string) => nombre.trim().toLowerCase().replace(/\s+/g, ' ');

/** Compara dos versiones de una matriz. Las áreas se emparejan por nombre (sin importar mayúsculas ni espacios). */
export function compararMatriz(a: MatrizSgc | undefined, b: MatrizSgc | undefined): CambioArea[] {
  const viejas = new Map((a?.areas ?? []).map((x) => [clave(x.nombre), x]));
  const nuevas = new Map((b?.areas ?? []).map((x) => [clave(x.nombre), x]));
  const out: CambioArea[] = [];
  for (const [k, nb] of nuevas) {
    const va = viejas.get(k);
    const ahora = avanceArea(nb).pct;
    if (!va) {
      out.push({ nombre: nb.nombre, tendencia: 'nueva', antes: null, ahora, delta: null, cambios: [] });
      continue;
    }
    const antes = avanceArea(va).pct;
    const cambios: CambioActividad[] = [];
    for (const act of ACTIVIDADES) {
      const e1 = va.estados[act.id] ?? null;
      const e2 = nb.estados[act.id] ?? null;
      if (e1 === e2) continue;
      const p1 = puntos(e1) ?? 0;
      const p2 = puntos(e2) ?? 0;
      cambios.push({ actividad: act, antes: e1, ahora: e2, sentido: p2 > p1 ? 1 : p2 < p1 ? -1 : 0 });
    }
    const delta = antes === null || ahora === null ? (ahora ?? 0) - (antes ?? 0) : ahora - antes;
    const tendencia: Tendencia = delta > UMBRAL_PTS ? 'subio' : delta < -UMBRAL_PTS ? 'bajo' : 'igual';
    out.push({ nombre: nb.nombre, tendencia, antes, ahora, delta, cambios });
  }
  for (const [k, va] of viejas)
    if (!nuevas.has(k)) out.push({ nombre: va.nombre, tendencia: 'quitada', antes: avanceArea(va).pct, ahora: null, delta: null, cambios: [] });
  return out;
}

export interface CambioActividadTotal {
  actividad: (typeof ACTIVIDADES)[number];
  antes: number | null;
  ahora: number | null;
}

export function compararActividades(a: MatrizSgc | undefined, b: MatrizSgc | undefined): CambioActividadTotal[] {
  const ra = a ? resumenMatriz(a).actividades : [];
  const rb = b ? resumenMatriz(b).actividades : [];
  return ACTIVIDADES.map((act) => ({
    actividad: act,
    antes: ra.find((x) => x.actividad.id === act.id)?.pct ?? null,
    ahora: rb.find((x) => x.actividad.id === act.id)?.pct ?? null,
  }));
}

export interface CambiosHallazgos {
  nuevos: Hallazgo[];
  cerrados: Hallazgo[];
  /** Cambiaron de estado sin cerrarse (p. ej. sin tratamiento → en proceso) o se reabrieron. */
  movidos: { h: Hallazgo; antes: EstadoHallazgo }[];
  quitados: Hallazgo[];
}

export function compararHallazgos(a: Hallazgo[] = [], b: Hallazgo[] = []): CambiosHallazgos {
  const va = new Map(a.map((h) => [h.id, h]));
  const vb = new Map(b.map((h) => [h.id, h]));
  const r: CambiosHallazgos = { nuevos: [], cerrados: [], movidos: [], quitados: [] };
  for (const h of b) {
    const o = va.get(h.id);
    if (!o) r.nuevos.push(h);
    else if (o.estado !== h.estado) {
      if (h.estado === 'finalizado') r.cerrados.push(h);
      else r.movidos.push({ h, antes: o.estado });
    }
  }
  for (const h of a) if (!vb.has(h.id)) r.quitados.push(h);
  return r;
}

export function compararChecklist(a: ItemCheck[] = [], b: ItemCheck[] = []) {
  const va = new Map(a.map((i) => [i.id, i]));
  const cambios = b.filter((i) => va.has(i.id) && (va.get(i.id)!.estado ?? null) !== (i.estado ?? null)).map((i) => ({ item: i, antes: va.get(i.id)!.estado ?? null }));
  const nuevos = b.filter((i) => !va.has(i.id));
  return { cambios, nuevos, antes: avanceChecklist(a), ahora: avanceChecklist(b) };
}

/** Indicadores de una foto, para la tabla de evolución mes a mes. */
export function indicadores(d: Partial<SgcDatos>, hoy: string) {
  const ncAbiertas = (d.hallazgos ?? []).filter((h) => h.estado !== 'finalizado').length;
  const ncSin = (d.hallazgos ?? []).filter((h) => h.estado === 'sin_tratamiento').length;
  const vencidas = (d.acciones ?? []).filter((a) => situacionAccion(a, hoy).sit === 'vencida').length;
  return {
    general: d.general ? resumenMatriz(d.general).total : null,
    colchones: d.colchones ? resumenMatriz(d.colchones).total : null,
    ncAbiertas,
    ncSin,
    vencidas,
    procedimientos: d.procedimientos ? avanceChecklist(d.procedimientos) : null,
  };
}

/** Último día de un mes "YYYY-MM" como "YYYY-MM-DD" (para evaluar vencimientos a esa fecha). */
export function finDeMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function nombreMes(mes: string, corto = false): string {
  const n = MESES[Number(mes.slice(5)) - 1]!;
  return corto ? `${n.slice(0, 3)} ${mes.slice(2, 4)}` : `${n} ${mes.slice(0, 4)}`;
}
