import { fetchDashboardSnapshotOrLatestShare, type Sheet } from './spreadsheet-snapshot';
import { valorDeCelda } from './formula-hoja';
import type { ObjetivosRentabilidad } from '@/lib/rentabilidad-objetivos';

/**
 * Objetivos de % de rentabilidad, cargados a mano en el tablero de Odoo "Reunión de equipo de gestión" (spreadsheet.dashboard 40),
 * bloque "RENTABILIDAD" de la hoja del año ("2026", "2027"…): filas Mensual, Acumulada y Trimestral, columnas C..N = enero..diciembre.
 * Solo lectura. Trimestral es una celda combinada cada tres meses: vale la primera (C, F, I, L); las de abajo guardan restos viejos.
 */
const DASHBOARD_ID = 40;
const DASHBOARD_LABEL = 'Reunión de equipo de gestión';

const norm = (s: string | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Siempre como fracción: "12.7%" y 0.127 son lo mismo. Un número suelto mayor a 1 es un % escrito sin el signo
 * (diciembre 2026 dice -2.7, que Odoo muestra como -270%): se toma como -2,7%.
 */
const aFraccion = (s: string | undefined): number | null => {
  const t = (s ?? '').trim().replace(',', '.');
  const m = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)\s*(%?)$/i.exec(t);
  if (!m) return null;
  const v = Number(m[1]);
  return m[2] || Math.abs(v) > 1 ? v / 100 : v;
};

export async function getObjetivosRentabilidad(): Promise<Record<string, ObjetivosRentabilidad>> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, DASHBOARD_LABEL);
  const leer = (h: string, celda: string) => doc.sheets.find((s) => norm(s.name) === norm(h))?.cells?.[celda]?.content;
  const valor = (s: Sheet, col: number, fila: number): number | null => {
    const celda = `${String.fromCharCode(67 + col)}${fila}`;
    const content = s.cells?.[celda]?.content;
    const v = content?.trim().startsWith('=') ? valorDeCelda(s.name ?? '', celda, leer, (x) => aFraccion(x) ?? 0) : aFraccion(content);
    return v == null ? null : Math.round(v * 10_000) / 100;
  };

  const out: Record<string, ObjetivosRentabilidad> = {};
  for (const s of doc.sheets) {
    const anio = norm(s.name);
    if (!/^20\d\d$/.test(anio)) continue;
    const titulo = Object.keys(s.cells ?? {}).find((k) => /^A\d+$/.test(k) && norm(s.cells?.[k]?.content) === 'rentabilidad');
    if (!titulo) continue;
    const desde = Number(titulo.slice(1));
    // Las filas se buscan por nombre, solo dentro del bloque.
    const fila = (nombre: string) => [1, 2, 3, 4, 5].map((n) => desde + n).find((n) => norm(s.cells?.[`A${n}`]?.content) === nombre);
    const leerFila = (nombre: string, cols: number[]) => {
      const f = fila(nombre);
      return cols.map((c) => (f ? valor(s, c, f) : null));
    };
    const meses = Array.from({ length: 12 }, (_, i) => i);
    const o = { mensual: leerFila('mensual', meses), acumulada: leerFila('acumulada', meses), trimestral: leerFila('trimestral', [0, 3, 6, 9]) };
    if ([...o.mensual, ...o.acumulada, ...o.trimestral].some((v) => v !== null)) out[anio] = o;
  }
  return out;
}

/** Los objetivos de un año, o null si no están cargados u Odoo no responde (la web usa el fijo). */
export async function getObjetivosRentabilidadSeguro(anio: number): Promise<ObjetivosRentabilidad | null> {
  try {
    return (await getObjetivosRentabilidad())[String(anio)] ?? null;
  } catch (e) {
    console.error('[objetivos-rentabilidad]', e instanceof Error ? e.message : e);
    return null;
  }
}
