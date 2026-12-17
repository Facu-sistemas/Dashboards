import type { CncData } from '@/lib/odoo/calidad-cnc';
import type { ParametroNota } from '@/components/calidad/calidad-demo-data';

/**
 * Misma cuenta que Planta > Calidad (CNC) (CalidadCncApp.tsx: `perdida` y `claveNota`), copiada acá para no tocar esa pestaña.
 * Si cambia la fórmula allá, hay que cambiarla acá también.
 */
interface Param {
  cuenta: boolean;
  flete: boolean;
  horas: number;
  pct: number;
}

const clave = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
const ALIAS: Record<string, string> = { 'SERVICIO POST VENTA': 'SERVI POS VENTA' };
export const claveNota = (t: string) => ALIAS[clave(t)] ?? clave(t);

/** % de flete de respaldo cuando el cliente no tiene región (el mismo valor inicial de la pestaña). */
export const FLETE_RESPALDO = 0.05;

export function perdida(importe: number, recupero: number, p: Param, fletePct: number, valorHora: number): number {
  const base = importe * p.pct;
  const flete = p.flete ? importe * fletePct : 0;
  return Math.max(0, base + flete + p.horas * valorHora - recupero);
}

/** Parámetros de la empresa tal cual vienen del archivo, como arranca la pestaña (solo las notas que se pierden enteras conservan %). */
export function paramsPorDefecto(parametros: ParametroNota[]): Record<string, Param> {
  return Object.fromEntries(parametros.map((p) => [p.nota, { cuenta: p.cuenta, flete: p.flete, horas: p.horas, pct: p.pct >= 1 ? 1 : 0 }]));
}

export function cncDelMes(
  data: Pick<CncData, 'notas' | 'valorHora'>,
  guardados: Record<string, Param>,
  parametros: ParametroNota[],
  importeMinimo: number,
  /** Solo las notas de esa área; sin valor, toda la empresa. */
  dueno?: string,
): { total: number; cuentan: number } {
  const params = { ...paramsPorDefecto(parametros), ...guardados };
  const info = new Map(parametros.map((p) => [claveNota(p.nota), p]));
  let total = 0;
  let cuentan = 0;
  for (const n of data.notas) {
    const meta = info.get(claveNota(n.nota));
    const p = meta ? params[meta.nota] : undefined;
    if (!meta || !p?.cuenta || n.importe < importeMinimo || (dueno && meta.dueno !== dueno)) continue;
    cuentan++;
    total += perdida(n.importe, 0, p, n.fletePct != null ? n.fletePct / 100 : FLETE_RESPALDO, data.valorHora);
  }
  return { total, cuentan };
}
