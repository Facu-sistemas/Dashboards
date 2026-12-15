import { searchReadAll } from './client';
import { fetchDashboardSnapshotOrLatestShare } from './spreadsheet-snapshot';

/**
 * Objetivo mensual de CNC en pesos, cargado a mano por Gerencia en la hoja "CNC" (antes "Home/Planta/Calidad (CNC)"
 * y "Hoja2") del dashboard de hojas de cálculo "Reunión de equipo de gestión" (spreadsheet.dashboard 40).
 * Un bloque por año: una fila "Objetivos | <año> | ENERO…DICIEMBRE" y debajo una fila por área
 * (Empresa, Producción, Comercial, Logística, Finanzas), con el monto del mes en cada columna. La fila Empresa suele
 * ser una fórmula =SUM(C3:C5): se evalúa acá, porque Odoo guarda la fórmula y no su resultado.
 *
 * Odoo guarda la hoja como un snapshot (base64) más una cola de revisiones
 * (comandos CREATE_SHEET / UPDATE_CELL); acá se reproduce la cola sobre el snapshot, salteando las
 * revisiones deshechas. Solo lectura.
 */

const DASHBOARD_ID = 40;
/** Pestaña del objetivo de CNC: hoy "CNC"; antes "Home/Planta/Calidad (CNC)" y "Hoja2". */
const HOJAS_CNC = ['cnc', 'home/planta/calidad (cnc)', 'hoja2'];
const normNombre = (n: string) => n.replace(/\s+/g, ' ').trim().toLowerCase();
const esHojaCnc = (n: string) => HOJAS_CNC.includes(normNombre(n));
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

type Celdas = Map<string, unknown>; // "col,row" (base 0) → contenido
type Zona = { left: number; right: number; top: number; bottom: number };
interface Comando {
  type: string;
  sheetId?: string;
  name?: string;
  newName?: string;
  col?: number;
  row?: number;
  content?: string;
  // Edición de la estructura de la hoja (insertar/borrar filas o columnas, mover o borrar rangos).
  dimension?: 'ROW' | 'COL';
  position?: 'before' | 'after';
  base?: number;
  quantity?: number;
  elements?: number[];
  target?: Zona[];
  targetSheetId?: string;
}
interface RevisionRow extends Record<string, unknown> {
  id: number;
  revision_id: string;
  commands: string;
}

/** "AB12" → "27,11" (col,row en base 0). */
function direccion(a: string): string | null {
  const m = /^([A-Z]+)(\d+)$/.exec(a);
  if (!m) return null;
  const col = [...m[1]!].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return `${col},${Number(m[2]) - 1}`;
}

/** Corre `cantidad` posiciones (negativa = hacia arriba o la izquierda) las celdas cuya fila/columna es >= `desde`. */
function desplazar(celdas: Celdas, dimension: 'ROW' | 'COL', desde: number, cantidad: number) {
  const movidas: [string, unknown][] = [];
  for (const [clave, v] of celdas) {
    const [col, row] = clave.split(',').map(Number) as [number, number];
    const idx = dimension === 'ROW' ? row : col;
    const nuevo = idx >= desde ? idx + cantidad : idx;
    movidas.push([dimension === 'ROW' ? `${col},${nuevo}` : `${nuevo},${row}`, v]);
  }
  celdas.clear();
  for (const [k, v] of movidas) celdas.set(k, v);
}

const enZona = (clave: string, z: Zona) => {
  const [col, row] = clave.split(',').map(Number) as [number, number];
  return col >= z.left && col <= z.right && row >= z.top && row <= z.bottom;
};

/**
 * Aplica a las celdas de una hoja los comandos de estructura que la dejan distinta a su snapshot. Sin esto, una fila
 * insertada arriba no corre lo que había abajo y los bloques quedan en otra fila que la que se ve en Odoo.
 */
function aplicarEstructura(celdas: Celdas, cmd: Comando, hojas: Map<string, { name: string; celdas: Celdas }>) {
  if (cmd.type === 'ADD_COLUMNS_ROWS' && cmd.dimension && cmd.base !== undefined && cmd.quantity) {
    desplazar(celdas, cmd.dimension, cmd.position === 'after' ? cmd.base + 1 : cmd.base, cmd.quantity);
  } else if (cmd.type === 'REMOVE_COLUMNS_ROWS' && cmd.dimension && cmd.elements) {
    for (const e of [...cmd.elements].sort((a, b) => b - a)) {
      for (const clave of [...celdas.keys()]) {
        const [col, row] = clave.split(',').map(Number) as [number, number];
        if ((cmd.dimension === 'ROW' ? row : col) === e) celdas.delete(clave);
      }
      desplazar(celdas, cmd.dimension, e + 1, -1);
    }
  } else if ((cmd.type === 'DELETE_CONTENT' || cmd.type === 'CLEAR_CELLS') && cmd.target) {
    for (const clave of [...celdas.keys()]) if (cmd.target.some((z) => enZona(clave, z))) celdas.delete(clave);
  } else if (cmd.type === 'MOVE_RANGES' && cmd.target?.length && cmd.col !== undefined && cmd.row !== undefined) {
    const [origen] = cmd.target as [Zona];
    const dx = cmd.col - origen.left;
    const dy = cmd.row - origen.top;
    const movidas: [string, unknown][] = [];
    for (const [clave, v] of celdas) {
      if (!cmd.target.some((z) => enZona(clave, z))) continue;
      const [col, row] = clave.split(',').map(Number) as [number, number];
      movidas.push([`${col + dx},${row + dy}`, v]);
    }
    for (const clave of [...celdas.keys()]) if (cmd.target.some((z) => enZona(clave, z))) celdas.delete(clave);
    const destino = hojas.get(cmd.targetSheetId ?? cmd.sheetId ?? '')?.celdas ?? celdas;
    for (const [k, v] of movidas) destino.set(k, v);
  }
}

/** Reproduce snapshot + revisiones y devuelve las celdas de la hoja que cumpla `esHoja`. */
export function celdasDeHoja(
  snapshotB64: string | false,
  revisiones: { revision_id: string; commands: string }[],
  esHoja: (nombre: string) => boolean = esHojaCnc
): Celdas | null {
  const hojas = new Map<string, { name: string; celdas: Celdas }>();
  if (snapshotB64) {
    const snap = JSON.parse(Buffer.from(snapshotB64, 'base64').toString('utf8')) as {
      sheets?: { id: string; name: string; cells?: Record<string, { content?: string }> }[];
    };
    for (const sh of snap.sheets ?? []) {
      const celdas: Celdas = new Map();
      for (const [a, c] of Object.entries(sh.cells ?? {})) {
        const d = direccion(a);
        if (d && c.content !== undefined) celdas.set(d, c.content);
      }
      hojas.set(sh.id, { name: sh.name, celdas });
    }
  }

  const parsed = revisiones.map((r) => ({ id: r.revision_id, data: JSON.parse(r.commands) as { type: string; commands?: Comando[]; undoneRevisionId?: string } }));
  const deshechas = new Set(parsed.flatMap((r) => (r.data.type === 'REVISION_UNDONE' && r.data.undoneRevisionId ? [r.data.undoneRevisionId] : [])));
  for (const r of parsed) {
    if (deshechas.has(r.id)) continue;
    for (const cmd of r.data.commands ?? []) {
      if (cmd.type === 'CREATE_SHEET' && cmd.sheetId) hojas.set(cmd.sheetId, { name: cmd.name ?? '', celdas: new Map() });
      else if (cmd.type === 'RENAME_SHEET' && cmd.sheetId && cmd.newName) {
        const h = hojas.get(cmd.sheetId);
        if (h) h.name = cmd.newName;
      }
      else if (cmd.type === 'UPDATE_CELL' && cmd.sheetId && cmd.col !== undefined && cmd.row !== undefined) {
        const h = hojas.get(cmd.sheetId);
        if (!h) continue;
        const clave = `${cmd.col},${cmd.row}`;
        if (cmd.content === undefined || cmd.content === '') h.celdas.delete(clave);
        else h.celdas.set(clave, cmd.content);
      }
      else if (cmd.sheetId) {
        const h = hojas.get(cmd.sheetId);
        if (h) aplicarEstructura(h.celdas, cmd, hojas);
      }
    }
  }
  return [...hojas.values()].find((h) => esHoja(h.name))?.celdas ?? null;
}

/** Objetivo de CNC en pesos por mes del año (1–12): el de la empresa y el de cada dueño que tenga fila en la hoja. */
export interface ObjetivosCnc {
  empresa: Record<number, number>;
  duenos: Record<string, Record<number, number>>;
}

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
/** Nombre de la fila en la hoja (sin tildes ni mayúsculas) → nombre del dueño en la app. */
const DUENO_POR_FILA: Record<string, string> = { produccion: 'Producción', comercial: 'Comercial', logistica: 'Logística', finanzas: 'Finanzas' };

/** "AB" → 27 (columna en base 0). */
const columnaDe = (letras: string) => [...letras.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Valor numérico de una celda. Entiende números y =SUM(rango); cualquier otra fórmula no se evalúa (null). */
function valorNumerico(celdas: Celdas, col: number, row: number, prof = 0): number | null {
  const v = celdas.get(`${col},${row}`);
  if (v === undefined) return null;
  const s = String(v).trim();
  if (s.startsWith('=')) {
    const m = /^=SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/i.exec(s);
    if (!m || prof >= 3) return null;
    const [c1, c2] = [columnaDe(m[1]!), columnaDe(m[3]!)].sort((a, b) => a - b) as [number, number];
    const [r1, r2] = [Number(m[2]) - 1, Number(m[4]) - 1].sort((a, b) => a - b) as [number, number];
    let total = 0;
    let hay = false;
    for (let c = c1; c <= c2; c++) {
      for (let r = r1; r <= r2; r++) {
        const x = valorNumerico(celdas, c, r, prof + 1);
        if (x !== null) {
          total += x;
          hay = true;
        }
      }
    }
    return hay ? total : null;
  }
  const n = Number(s.replace(',', '.'));
  return s !== '' && Number.isFinite(n) ? n : null;
}

/**
 * Objetivos del año pedido. Lee solo el bloque cuyo encabezado es "Objetivos | <year>" (si la hoja tiene encabezados de año
 * y no está el pedido, no hay objetivos); sin `year` toma el primer bloque. Si falta un mes en la fila Empresa, se suma
 * lo de los dueños de ese mes.
 */
export function objetivosDeCeldas(celdas: Celdas, year?: number): ObjetivosCnc {
  const vacio: ObjetivosCnc = { empresa: {}, duenos: {} };
  const filasDeAnio = new Map<number, number>(); // año → fila (base 0) del encabezado
  const filasConMes: number[] = [];
  for (const [clave, v] of celdas) {
    const [col, row] = clave.split(',').map(Number) as [number, number];
    const n = Number(String(v).trim());
    if (col === 1 && Number.isInteger(n) && n > 2000 && String(celdas.get(`0,${row}`) ?? '').trim().toLowerCase() === 'objetivos') filasDeAnio.set(n, row);
    if (MESES.includes(String(v).trim().toLowerCase())) filasConMes.push(row);
  }
  const fila =
    filasDeAnio.size > 0
      ? year !== undefined
        ? filasDeAnio.get(year)
        : Math.min(...filasDeAnio.values())
      : filasConMes.length
        ? Math.min(...filasConMes)
        : undefined;
  if (fila === undefined) return vacio;
  return leerBloqueCnc(celdas, fila);
}

/** Objetivos de CNC de una hoja anual ("2026", "2027"…): están bajo la fila «Objetivos CNC». */
export function objetivosDeHojaAnual(celdas: Celdas): ObjetivosCnc {
  for (const [clave, v] of celdas) {
    const [col, row] = clave.split(',').map(Number) as [number, number];
    if (col === 0 && sinTildes(String(v)) === 'objetivos cnc') return leerBloqueCnc(celdas, row);
  }
  return { empresa: {}, duenos: {} };
}

/** Lee las filas de áreas que están debajo de la fila de encabezado `fila` (la de los meses). */
function leerBloqueCnc(celdas: Celdas, fila: number): ObjetivosCnc {
  const mesDeColumna = new Map<number, number>(); // columna → mes 1–12
  for (const [clave, v] of celdas) {
    const [col, row] = clave.split(',').map(Number) as [number, number];
    const m = MESES.indexOf(String(v).trim().toLowerCase());
    if (row === fila && m >= 0) mesDeColumna.set(col, m + 1);
  }

  // Una fila por área, hasta la primera fila sin nombre o el siguiente "Objetivos".
  const porFila = new Map<string, Record<number, number>>();
  for (let r = fila + 1; ; r++) {
    const etiqueta = String(celdas.get(`0,${r}`) ?? '').trim();
    if (!etiqueta || sinTildes(etiqueta) === 'objetivos') break;
    const valores: Record<number, number> = {};
    for (const [col, mes] of mesDeColumna) {
      const x = valorNumerico(celdas, col, r);
      if (x !== null) valores[mes] = x;
    }
    porFila.set(sinTildes(etiqueta), valores);
  }

  const duenos: Record<string, Record<number, number>> = {};
  for (const [clave, nombre] of Object.entries(DUENO_POR_FILA)) {
    const v = porFila.get(clave);
    if (v && Object.keys(v).length) duenos[nombre] = v;
  }
  const empresa: Record<number, number> = { ...(porFila.get('empresa') ?? {}) };
  for (let mes = 1; mes <= 12; mes++) {
    if (empresa[mes] !== undefined) continue;
    const delMes = Object.values(duenos).flatMap((d) => (d[mes] !== undefined ? [d[mes]!] : []));
    if (delMes.length) empresa[mes] = delMes.reduce((s, x) => s + x, 0);
  }
  return { empresa, duenos };
}

/** Lee el dashboard "Reunión de equipo de gestión" y devuelve las celdas de la hoja que cumpla `esHoja`. */
export async function cargarCeldasDeGestion(esHoja: (nombre: string) => boolean): Promise<Celdas | null> {
  const [dash, revs] = await Promise.all([
    searchReadAll<{ id: number; spreadsheet_snapshot: string | false }>({
      model: 'spreadsheet.dashboard',
      domain: [['id', '=', DASHBOARD_ID]],
      fields: ['spreadsheet_snapshot'],
    }),
    searchReadAll<RevisionRow>({
      model: 'spreadsheet.revision',
      domain: [
        ['res_model', '=', 'spreadsheet.dashboard'],
        ['res_id', '=', DASHBOARD_ID],
      ],
      fields: ['revision_id', 'commands'],
      order: 'id',
    }),
  ]);
  return celdasDeHoja(dash[0]?.spreadsheet_snapshot ?? false, revs, esHoja);
}

/** Celdas de la hoja del año ("2026"…) del tablero de gestión, o null si esa hoja no existe. */
export async function celdasDeHojaAnual(year: number): Promise<Celdas | null> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, 'Reunión de equipo de gestión');
  const hoja = doc.sheets.find((sh) => normNombre(sh.name ?? '') === String(year));
  if (!hoja?.cells) return null;
  const celdas: Celdas = new Map();
  for (const [a, c] of Object.entries(hoja.cells)) {
    const d = direccion(a);
    if (d && c.content !== undefined) celdas.set(d, c.content);
  }
  return celdas;
}

export async function getCncObjetivos(year?: number): Promise<ObjetivosCnc> {
  try {
    // Hoja del año, si existe ("2026"…): trae los objetivos de CNC junto con los demás. Si no, la hoja "CNC" con un bloque por año.
    if (year !== undefined) {
      const celdasAnual = await celdasDeHojaAnual(year);
      if (celdasAnual) {
        const o = objetivosDeHojaAnual(celdasAnual);
        if (Object.keys(o.empresa).length || Object.keys(o.duenos).length) return o;
      }
    }
    const celdas = await cargarCeldasDeGestion(esHojaCnc);
    return celdas ? objetivosDeCeldas(celdas, year) : { empresa: {}, duenos: {} };
  } catch (err) {
    // Sin objetivo el indicador igual funciona: solo falta la meta.
    console.error('[cnc-objetivos]', err instanceof Error ? err.message : err);
    return { empresa: {}, duenos: {} };
  }
}

export { MESES as MESES_OBJETIVO };
