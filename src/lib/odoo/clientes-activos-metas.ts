import { fetchDashboardSnapshotOrLatestShare, type Sheet } from './spreadsheet-snapshot';
import { valorDeCelda } from './formula-hoja';

/**
 * Meta mensual de clientes activos, cargada a mano en el tablero de Odoo "Reunión de equipo de gestión" (spreadsheet.dashboard 40).
 * Se lee la fila "Cliente Activo" de la hoja del año ("2026", "2027"…) y, si esa hoja no existe o no la tiene, el bloque del año en la
 * hoja "Cliente activo" (encabezado "Objetivos activo | <año> | ENERO…"). Columnas C..N = enero..diciembre. Solo lectura.
 */

const DASHBOARD_ID = 40;
const DASHBOARD_LABEL = 'Reunión de equipo de gestión';

/** Año → 12 metas (enero..diciembre); null = mes sin meta cargada. */
export type MetasClientesActivos = Record<string, (number | null)[]>;

const norm = (s: string | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const esFilaMeta = (s: string | undefined) => ['cliente activo', 'clientes activos'].includes(norm(s));
const aNumero = (s: string | undefined) => Number((s ?? '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '')) || 0;

export async function getMetasClientesActivos(): Promise<MetasClientesActivos> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, DASHBOARD_LABEL);
  const hoja = (nombre: string) => doc.sheets.find((s) => norm(s.name) === norm(nombre));
  const leer = (h: string, celda: string) => hoja(h)?.cells?.[celda]?.content;

  const metasDeFila = (s: Sheet, fila: number): (number | null)[] =>
    Array.from({ length: 12 }, (_, i) => {
      const celda = `${String.fromCharCode(67 + i)}${fila}`;
      const content = s.cells?.[celda]?.content;
      const v = content?.trim().startsWith('=') ? valorDeCelda(s.name ?? '', celda, leer, aNumero) : aNumero(content);
      return v && v > 0 ? v : null;
    });
  const filasDeA = (s: Sheet) =>
    Object.keys(s.cells ?? {})
      .filter((k) => /^A\d+$/.test(k))
      .map((k) => Number(k.slice(1)))
      .sort((a, b) => a - b);

  const metas: MetasClientesActivos = {};
  const guardar = (anio: string, s: Sheet, fila: number) => {
    const m = metasDeFila(s, fila);
    if (m.some((v) => v !== null)) metas[anio] = m;
  };

  const vieja = hoja('Cliente activo');
  if (vieja) {
    let anio: string | null = null;
    for (const f of filasDeA(vieja)) {
      const b = (vieja.cells?.[`B${f}`]?.content ?? '').trim();
      if (/^20\d\d$/.test(b)) anio = b;
      else if (anio && esFilaMeta(vieja.cells?.[`A${f}`]?.content)) guardar(anio, vieja, f);
    }
  }
  for (const s of doc.sheets) {
    const anio = norm(s.name);
    if (!/^20\d\d$/.test(anio)) continue;
    // El título del bloque ("CLIENTES ACTIVOS") no tiene números: `guardar` lo descarta y queda la fila con las metas.
    for (const f of filasDeA(s)) if (esFilaMeta(s.cells?.[`A${f}`]?.content)) guardar(anio, s, f);
  }
  return metas;
}
