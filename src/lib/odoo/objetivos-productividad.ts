import { fetchDashboardSnapshotOrLatestShare } from './spreadsheet-snapshot';

/**
 * Objetivo de productividad de mano de obra, cargado a mano en el tablero de Odoo "Reunión de equipo de gestión" (spreadsheet.dashboard 40),
 * bloque "OBJETIVO DE PRODUCTIVIDAD" de la hoja del año ("2027"…): filas Total, Sillones y Colchones, columnas C..N = enero..diciembre.
 * Un mes vacío hereda el último objetivo cargado antes (hoy solo está enero: 85% vale para todo el año hasta que se cargue otro).
 * Solo lectura. Si no hay objetivo cargado para el año, devuelve null y el indicador usa el fijo del catálogo.
 */
const DASHBOARD_ID = 40;
const DASHBOARD_LABEL = 'Reunión de equipo de gestión';

export type FilaProductividad = 'total' | 'sillones' | 'colchones';
const FILAS: Record<string, FilaProductividad> = { total: 'total', sillones: 'sillones', colchones: 'colchones' };

const norm = (s: string | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const aPct = (s: string | undefined): number | null => {
  const t = (s ?? '').trim().replace('%', '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  return v > 0 ? Math.round((v <= 1 ? v * 100 : v) * 100) / 100 : null;
};

/** Año ('2027') → fila → 12 objetivos en % (null = sin objetivo cargado hasta ese mes). Ya con la herencia de meses vacíos aplicada. */
export type ObjetivosProductividad = Record<string, Partial<Record<FilaProductividad, (number | null)[]>>>;

export async function getObjetivosProductividad(): Promise<ObjetivosProductividad> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, DASHBOARD_LABEL);
  const out: ObjetivosProductividad = {};
  for (const s of doc.sheets) {
    const anio = norm(s.name);
    if (!/^20\d\d$/.test(anio)) continue;
    const celdas = s.cells ?? {};
    const titulo = Object.keys(celdas).find((k) => /^A\d+$/.test(k) && norm(celdas[k]?.content) === 'objetivo de productividad');
    if (!titulo) continue;
    const base = Number(titulo.slice(1));
    // Las filas del bloque siguen al título hasta la primera fila sin nombre (Total, Sillones, Colchones).
    for (let fila = base + 1; fila <= base + 6; fila++) {
      const clave = FILAS[norm(celdas[`A${fila}`]?.content)];
      if (!clave) break;
      let ultimo: number | null = null;
      (out[anio] ??= {})[clave] = Array.from({ length: 12 }, (_, i) => {
        const v = aPct(celdas[`${String.fromCharCode(67 + i)}${fila}`]?.content);
        if (v != null) ultimo = v;
        return ultimo;
      });
    }
  }
  return out;
}

/** Igual que getObjetivosProductividad pero sin romper si Odoo no responde. */
export async function getObjetivoProductividadSeguro(mes: string, fila: FilaProductividad = 'total'): Promise<number | null> {
  try {
    const todos = await getObjetivosProductividad();
    return todos[mes.slice(0, 4)]?.[fila]?.[Number(mes.slice(5, 7)) - 1] ?? null;
  } catch (e) {
    console.error('[objetivos-productividad]', e instanceof Error ? e.message : e);
    return null;
  }
}
