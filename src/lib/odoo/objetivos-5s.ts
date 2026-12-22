import { fetchDashboardSnapshotOrLatestShare, type Sheet } from './spreadsheet-snapshot';
import { valorDeCelda } from './formula-hoja';
import type { ClaveObjetivo5s, Objetivos5s } from '@/components/calidad/s5-calc';

/**
 * Objetivos mensuales de la auditoría 5S, cargados a mano en el tablero de Odoo "Reunión de equipo de gestión" (spreadsheet.dashboard 40),
 * bloque "OBJETIVOS ORDEN Y LIMPIEZA" de la hoja del año ("2026", "2027"…): filas Linea 3S, Almacen 4S y Producto Terminado 4S,
 * columnas C..N = enero..diciembre. Solo lectura. Si falta una fila o un mes, la web usa los objetivos fijos de s5-calc.
 */
const DASHBOARD_ID = 40;
const DASHBOARD_LABEL = 'Reunión de equipo de gestión';

const norm = (s: string | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
/**
 * Las celdas guardan el número crudo (0.55 = 55%), con punto decimal: no sirve el parser de miles/coma de las otras hojas.
 * Si alguien lo carga como texto ("55,5%") también se entiende.
 */
const aNumero = (s: string | undefined) => {
  const t = (s ?? '').trim().replace('%', '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : 0;
};

const FILAS: Record<string, ClaveObjetivo5s> = {
  'linea 3s': 'l3s',
  'almacen 4s': 'almacen4s',
  'producto terminado 4s': 'pt4s',
};

/** El objetivo puede venir como 0,5 (formato %) o como 50: se devuelve siempre en %. */
const aPct = (v: number): number | null => (v > 0 ? Math.round((v <= 1 ? v * 100 : v) * 100) / 100 : null);

export async function getObjetivos5s(): Promise<Objetivos5s> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, DASHBOARD_LABEL);
  const hoja = (nombre: string) => doc.sheets.find((s) => norm(s.name) === norm(nombre));
  const leer = (h: string, celda: string) => hoja(h)?.cells?.[celda]?.content;

  const mesesDeFila = (s: Sheet, fila: number): (number | null)[] =>
    Array.from({ length: 12 }, (_, i) => {
      const celda = `${String.fromCharCode(67 + i)}${fila}`;
      const content = s.cells?.[celda]?.content;
      const v = content?.trim().startsWith('=') ? valorDeCelda(s.name ?? '', celda, leer, aNumero) : aNumero(content);
      return v == null ? null : aPct(v);
    });

  const out: Objetivos5s = {};
  for (const s of doc.sheets) {
    const anio = norm(s.name);
    if (!/^20\d\d$/.test(anio)) continue;
    for (const k of Object.keys(s.cells ?? {})) {
      if (!/^A\d+$/.test(k)) continue;
      const clave = FILAS[norm(s.cells?.[k]?.content)];
      if (!clave) continue;
      const meses = mesesDeFila(s, Number(k.slice(1)));
      if (meses.some((v) => v !== null)) (out[anio] ??= {})[clave] = meses;
    }
  }
  return out;
}

/** Igual que getObjetivos5s pero sin romper si Odoo no responde: devuelve {} y la web usa los objetivos fijos. */
export async function getObjetivos5sSeguro(): Promise<Objetivos5s> {
  try {
    return await getObjetivos5s();
  } catch (e) {
    console.error('[objetivos-5s]', e instanceof Error ? e.message : e);
    return {};
  }
}
