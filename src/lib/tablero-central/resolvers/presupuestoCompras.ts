import type { Resolver } from './tipos';
import { leerEstadoPresupuestoMp } from '@/lib/supabase/presupuesto-mp-estado';
import snapshot from '@/data/presupuesto-mp.json';

type Libro = {
  meta?: { aprob?: { clave: number; mes: string; cerrado?: boolean }[] };
  cols: string[];
  rows: (string | number)[][];
  cerrados?: { clave: number; mes: string; version?: string; rows: number[][] }[];
};

/** Presupuesto (aprobado + entrante comprometido) y compra real de un mes cerrado del libro, en $. Función pura. */
export function totalesMesCerrado(libro: Libro, clave: number): { presupuesto: number; real: number } | null {
  const c = libro.cerrados?.find((x) => x.clave === clave);
  if (c) return { presupuesto: c.rows.reduce((s, r) => s + (r[8] ?? 0), 0), real: c.rows.reduce((s, r) => s + (r[9] ?? 0), 0) };
  const aprob = libro.meta?.aprob ?? [];
  const i = aprob.findIndex((a) => a.clave === clave && a.cerrado);
  if (i < 0) return null;
  const k = i + 1;
  const col = (n: string) => libro.cols.indexOf(n);
  const [a, e, r] = [col(`Aprob $ ${k}`), col(`Entr aprob $ ${k}`), col(`Real $ ${k}`)];
  let presupuesto = 0;
  let real = 0;
  for (const row of libro.rows) {
    presupuesto += (a >= 0 ? Number(row[a]) || 0 : 0) + (e >= 0 ? Number(row[e]) || 0 : 0);
    real += r >= 0 ? Number(row[r]) || 0 : 0;
  }
  return { presupuesto, real };
}

/**
 * Cumplimiento del presupuesto de compras (%) = compra real / presupuesto aprobado × 100, solo de MATERIA PRIMA y solo de
 * meses cerrados del tablero "Presupuesto y cumplimiento MP" (libro publicado en Supabase o, si no hay, la foto de
 * src/data/presupuesto-mp.json). No cubre otras compras (insumos generales, servicios). Los meses abiertos o anteriores a
 * octubre 2026 (sin presupuesto aprobado) devuelven null. Solo lectura.
 */
export const presupuestoCompras: Resolver = async ({ mes }) => {
  const g = await leerEstadoPresupuestoMp();
  const libro = (g ? g.datos : snapshot) as Libro;
  const t = totalesMesCerrado(libro, Number(mes.replace('-', '')));
  if (!t) return { valor: null, detalle: 'El mes no está cerrado en el tablero de presupuesto de MP (solo se mide al cierre).' };
  if (t.presupuesto <= 0) return { valor: null, detalle: 'El mes cerrado no tiene presupuesto aprobado.' };
  const M = (n: number) => `$${(n / 1e6).toFixed(1)} M`;
  return {
    valor: (t.real / t.presupuesto) * 100,
    detalle: `Compra real de MP ${M(t.real)} / presupuesto aprobado ${M(t.presupuesto)} (aprobado + entrante comprometido). Solo materia prima, mes cerrado del libro.`,
  };
};
