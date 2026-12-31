import { fetchDashboardSnapshotOrLatestShare, getDashboardWriteDate, colLetterToIndex, type SheetDoc } from './spreadsheet-snapshot';
import { valorDeCelda } from './formula-hoja';
import { reventaSumaAlEq } from '@/lib/equivalente-por-monto';
import { OdooError } from './types';
import { getArgentinaTodayIso } from './oee';

/**
 * "Objetivos" — the ONE manually-typed table this whole area is allowed to
 * depend on (per explicit instruction: everything else must be computed
 * from Odoo's real transactional data or in code, not hand-loaded). Lives
 * in Odoo as `spreadsheet.dashboard` id 40 ("Reunión de equipo de
 * gestión") — the same dashboard the team's own share link
 * (grupofrontera.odoo.com/dashboard/share/74/...) points at. Confirmed
 * live (2026-09-18): 18 fixed rows, no formulas, columns C..N = Ene..Dic,
 * O = Total. Row labels below are matched by normalized text (accents/case
 * stripped) rather than hardcoded row numbers — same defensive pattern
 * tabla.gs (the Google Sheets version of this dashboard, see public/data/)
 * uses, so inserting/reordering a row in Odoo doesn't silently break this.
 */

const DASHBOARD_ID = 40;
const DASHBOARD_LABEL = 'Reunión de equipo de gestión';
const MONTH_COL_START = 2; // column C (0-indexed) = Enero
const MONTH_COL_END = 13; // column N = Diciembre
const TOTAL_COL = 14; // column O = Total del año, tal cual está cargado en la planilla (no recalculado acá)

/** Unidades por categoría, en la medida de la planilla: sillones en UE, colchones y reventa en unidades, block en kg. */
export interface CantidadesPlan {
  sillones: number;
  colchones: number;
  block: number;
  reventa: number;
}

/** Una fila de «equivalente unidades» de la planilla, tal cual la calcula Odoo. */
export interface FilaEquivalente {
  mensual: number[];
  total: number;
  /** Pasa cantidades a equivalente con la MISMA fórmula de la celda del mes (0 = enero). null si la celda no es una fórmula sobre las filas por categoría. */
  convertir: (mes: number, cantidades: CantidadesPlan) => number | null;
}

export interface ObjetivosGerencia {
  /** «Plan de venta equivalente Unidades» (VENTAS CONSENSUADO). */
  planEquivalente: FilaEquivalente;
  /** «Consensuado equivalente Unidades» (PRODUCCION CONSENSUADO). */
  produccionEquivalente: FilaEquivalente;
  /** «Facturación equivalente Unidades» (FACTURACION CONSENSUADO). En cero si la fila todavía no está en la planilla. */
  facturacionEquivalente: FilaEquivalente;
  /** 12 entries, Ene..Dic, salvo que se indique lo contrario. */
  /** `reventa` en $ (hoja "Facturacion($)"); `reventaCant`, las unidades del plan (hoja "Gerencia General"). */
  ventas: { sillones: number[]; colchones: number[]; block: number[]; reventa: number[]; reventaCant: number[] };
  produccion: { sillones: number[]; colchones: number[] };
  facturacionUnidades: { sillones: number[]; colchones: number[]; block: number[] };
  /** Hoja "Facturacion($)": por categoría y el total (su suma). Vacía si la hoja no existe. */
  facturacionPesos: { total: number[]; sillones: number[]; colchones: number[]; block: number[]; reventa: number[] };
  /** Columna "O = Total" de la misma planilla — el consensuado anual completo, para no tener que ir a Odoo a buscarlo. */
  totales: {
    ventas: { sillones: number; colchones: number; block: number; reventa: number };
    produccion: { sillones: number; colchones: number };
    facturacionUnidades: { sillones: number; colchones: number; block: number };
    facturacionPesos: number;
    facturacionPesosCategorias: { sillones: number; colchones: number; block: number; reventa: number };
  };
}

function normalize(s: string | undefined): string {
  if (!s) return '';
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumberEsAr(raw: string | undefined): number {
  if (!raw) return 0;
  let s = raw.trim();
  if (s.startsWith('#')) return 0; // #DIV/0!, #REF!, etc.
  s = s.replace(/[^0-9,.\-]/g, '');
  if (s.indexOf(',') > -1) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

interface Row {
  /** Número de fila en la hoja (1-based). */
  fila: number;
  label: string;
  values: number[];
  total: number;
}

/** Pestaña de objetivos de Gerencia General: se busca por nombre ("Hoja1" era el nombre anterior). */
const HOJAS_GERENCIA = ['gerencia general', 'hoja1'];
/** Pestaña con el objetivo en $, total y por categoría. Opcional: si no existe, esas filas quedan en 0. */
const HOJAS_PESOS = ['facturacion($)', 'facturacion ($)', 'facturacion $'];

function hojaDe(doc: SheetDoc, nombres: string[]) {
  return doc.sheets.find((s) => nombres.includes(normalize(s.name)));
}

function readRows(doc: SheetDoc, nombres: string[] = HOJAS_GERENCIA, opcional = false): Row[] {
  const sheet = hojaDe(doc, nombres);
  if (!sheet && opcional) return [];
  if (!sheet) {
    const nombres = doc.sheets.map((s) => `"${s.name ?? ''}"`).join(', ');
    throw new OdooError(`No se encontró la pestaña "Gerencia General" en "${DASHBOARD_LABEL}" (pestañas: ${nombres || 'ninguna'})`);
  }
  if (!sheet.cells) throw new OdooError(`No se pudo leer la pestaña "Gerencia General" de "${DASHBOARD_LABEL}" (hoja vacía)`);
  const cells = sheet.cells;
  // Odoo guarda la fórmula y no su resultado (en 2027 los $ son «ticket × cantidad de Gerencia General»): se evalúa acá.
  const leerCelda = (hoja: string, celda: string) => hojaDe(doc, [normalize(hoja)])?.cells?.[celda]?.content;
  const numero = (celda: string, content: string | undefined): number =>
    content?.trim().startsWith('=') ? (valorDeCelda(sheet.name ?? '', celda, leerCelda, parseNumberEsAr) ?? 0) : parseNumberEsAr(content);

  const byRow = new Map<number, Map<number, string>>();
  let maxRow = 0;
  for (const key of Object.keys(cells)) {
    const match = /^([A-Z]+)(\d+)$/.exec(key);
    if (!match) continue;
    const col = colLetterToIndex(match[1]!);
    const row = Number(match[2]);
    maxRow = Math.max(maxRow, row);
    const content = cells[key]?.content;
    if (content === undefined) continue;
    if (!byRow.has(row)) byRow.set(row, new Map());
    byRow.get(row)!.set(col, content);
  }

  const rows: Row[] = [];
  for (let r = 1; r <= maxRow; r++) {
    const rowCells = byRow.get(r);
    const label = rowCells?.get(0) ?? '';
    const values: number[] = [];
    for (let c = MONTH_COL_START; c <= MONTH_COL_END; c++) {
      values.push(numero(`${String.fromCharCode(65 + c)}${r}`, rowCells?.get(c)));
    }
    const total = numero(`${String.fromCharCode(65 + TOTAL_COL)}${r}`, rowCells?.get(TOTAL_COL));
    rows.push({ fila: r, label, values, total });
  }
  return rows;
}

function find(rows: Row[], from: number, to: number, ...labels: string[]): Row | undefined {
  const normLabels = labels.map(normalize);
  for (let i = Math.max(0, from); i < Math.min(rows.length, to); i++) {
    if (normLabels.includes(normalize(rows[i]!.label))) return rows[i];
  }
  return undefined;
}

function sectionStart(rows: Row[], ...labels: string[]): number {
  const normLabels = labels.map(normalize);
  const idx = rows.findIndex((r) => normLabels.includes(normalize(r.label)));
  return idx === -1 ? rows.length : idx;
}

function values(row: Row | undefined): number[] {
  return row?.values ?? new Array(12).fill(0);
}

function total(row: Row | undefined): number {
  return row?.total ?? 0;
}

export function getObjetivosWriteDate(): Promise<string | null> {
  return getDashboardWriteDate(DASHBOARD_ID);
}

/**
 * La hoja trae un bloque por año, uno debajo del otro; cada bloque arranca con
 * una fila "Objetivos | <año> | ENERO ...". Devuelve las filas de ese bloque
 * (hasta el siguiente encabezado). Si la hoja no tiene encabezados de año
 * (formato viejo, un solo bloque) devuelve todas las filas. Si tiene
 * encabezados pero ninguno es del año pedido, devuelve [] (objetivos en 0,
 * no los de otro año).
 */
function rowsDelAnio(doc: SheetDoc, rows: Row[], year: number, nombres: string[] = HOJAS_GERENCIA): Row[] {
  const sheet = hojaDe(doc, nombres);
  if (!sheet) return rows;
  const yearOfRow = (r: number): number | null => {
    const raw = sheet.cells?.[`B${r + 1}`]?.content;
    const n = Number(String(raw ?? '').trim());
    return esEncabezadoDeAnio(sheet, r + 1, nombres) && Number.isInteger(n) && n > 2000 ? n : null;
  };
  const headers: { row: number; year: number }[] = [];
  for (let r = 0; r < rows.length; r++) {
    const y = yearOfRow(r);
    if (y !== null) headers.push({ row: r, year: y });
  }
  if (headers.length === 0) return rows;
  const idx = headers.findIndex((h) => h.year === year);
  if (idx === -1) return [];
  const from = headers[idx]!.row + 1;
  const to = headers[idx + 1]?.row ?? rows.length;
  return rows.slice(from, to);
}

/**
 * ¿La fila `fila` (1-based) es el encabezado de un bloque anual? En «Gerencia General» el título tiene que ser exactamente
 * "Objetivos" (ahí hay otros bloques con año, como "Objetivos activo", que no son un bloque de objetivos). En «Facturacion($)»
 * el título lo retocan a mano ("Objetivos FACTURACION $", "IVENTARIO"...): alcanza con año en B y "ENERO" en C, y se perdía el
 * año entero con solo cambiar el título.
 */
function esEncabezadoDeAnio(sheet: { cells?: Record<string, { content?: string }> }, fila: number, nombres: string[]): boolean {
  if (nombres === HOJAS_PESOS) return normalize(sheet.cells?.[`C${fila}`]?.content) === 'enero';
  return normalize(sheet.cells?.[`A${fila}`]?.content) === 'objetivos';
}

/** Años que tienen bloque cargado en la planilla de objetivos (en "Gerencia General" o en "Facturacion($)": alcanza con que una de las dos lo tenga). */
export async function getAniosConObjetivos(): Promise<number[]> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, DASHBOARD_LABEL);
  const years = new Set<number>();
  for (const sh of doc.sheets) {
    const n = Number(normalize(sh.name));
    if (Number.isInteger(n) && n > 2000) years.add(n);
  }
  for (const [sheet, nombres] of [[hojaDe(doc, HOJAS_GERENCIA) ?? doc.sheets[0], HOJAS_GERENCIA], [hojaDe(doc, HOJAS_PESOS), HOJAS_PESOS]] as const) {
    for (const [key, cell] of Object.entries(sheet?.cells ?? {})) {
      const m = /^B(\d+)$/.exec(key);
      if (!m) continue;
      const n = Number(String(cell?.content ?? '').trim());
      if (esEncabezadoDeAnio(sheet!, Number(m[1]), nombres) && Number.isInteger(n) && n > 2000) years.add(n);
    }
  }
  return [...years].sort((a, b) => a - b);
}

/** @param year año del bloque de la planilla a leer (por defecto, el año en curso en Argentina). */
export async function getObjetivosGerencia(year: number = Number(getArgentinaTodayIso().slice(0, 4))): Promise<ObjetivosGerencia> {
  const doc = await fetchDashboardSnapshotOrLatestShare(DASHBOARD_ID, DASHBOARD_LABEL);
  // Hoja del año ("2026", "2027"…): todos los objetivos del año en una sola hoja. Si todavía no existe, se lee el formato anterior
  // (un bloque por año dentro de «Gerencia General» y de «Facturacion($)»).
  const nombreAnio = [String(year)];
  const hojaAnual = hojaDe(doc, nombreAnio);
  const rows = hojaAnual ? readRows(doc, nombreAnio) : rowsDelAnio(doc, readRows(doc), year);

  const produccionStart = sectionStart(rows, 'produccion consensuado');
  const facturacionStart = sectionStart(rows, 'facturacion consensuado');

  // Los "días hábiles transcurridos/del mes" de esta planilla (filas
  // "Dias habil trascurrido en el mes" / "dias habil del mes") NO se usan
  // — confirmado en vivo que pueden estar desactualizados (ver
  // business-calendar.ts). Ese cálculo ahora es dinámico, desde el
  // calendario laboral oficial de la compañía en Odoo.

  // VENTAS CONSENSUADO block: from the top (no header row precedes it in
  // this dashboard) up to "PRODUCCION CONSENSUADO".
  const ventasSillonesRow = find(rows, 0, produccionStart, 'consensuado sillones equivalente');
  const ventasColchonesRow = find(rows, 0, produccionStart, 'consensuado colchones unidad');
  const ventasBlockRow = find(rows, 0, produccionStart, 'plande venta block', 'plan de venta block');
  // Desde 12/2026 esta hoja lleva las UNIDADES de reventa (fila «Consensuado REVENTA»); los $ están en la hoja "Facturacion($)".
  const ventasReventaCantRow = find(rows, 0, produccionStart, 'consensuado reventa', 'concensuado reventa');

  // PRODUCCION CONSENSUADO block: up to "FACTURACION CONSENSUADO".
  const produccionSillonesRow = find(rows, produccionStart, facturacionStart, 'consensuado sillones equivalente');
  const produccionColchonesRow = find(rows, produccionStart, facturacionStart, 'consensuado colchones unidad');

  // FACTURACION CONSENSUADO block: to the end.
  const facturacionSillonesRow = find(rows, facturacionStart, rows.length, 'consensuado sillones equivalente');
  const facturacionColchonesRow = find(rows, facturacionStart, rows.length, 'consensuado colchones unidad');
  const facturacionBlockRow = find(rows, facturacionStart, rows.length, 'consensuado block equivalente');

  // Hoja "Facturacion($)": objetivo en $ por categoría y el total, que es su suma. El total NO sale de «Concensuado en $» de
  // Gerencia General: ese número no coincide con las categorías y en 2027 repite el de 2026 (decidido 10/12/2026).
  const rowsPesos = hojaAnual ? rows : rowsDelAnio(doc, readRows(doc, HOJAS_PESOS, true), year, HOJAS_PESOS);
  const facturacionPesosRow = find(rowsPesos, 0, rowsPesos.length, 'objetivo $ consensuado');
  const pesosSillonesRow = find(rowsPesos, 0, rowsPesos.length, 'consensuado sillones $', 'concensuado sillones $');
  const pesosColchonesRow = find(rowsPesos, 0, rowsPesos.length, 'consensuado colchones $', 'concensuado colchones $');
  const pesosBlockRow = find(rowsPesos, 0, rowsPesos.length, 'consensuado block $', 'concensuado block $');
  const pesosReventaRow = find(rowsPesos, 0, rowsPesos.length, 'consensuado reventa $', 'concensuado reventa $');

  // Totales equivalentes: el objetivo se toma de la fila de la planilla y su fórmula se reutiliza para el real, así los factores
  // que se cambien en Odoo (colchones por sillón, kg de block, reventa) valen para los dos.
  const hoja = hojaDe(doc, hojaAnual ? nombreAnio : HOJAS_GERENCIA);
  const filasVentas = [ventasSillonesRow, ventasColchonesRow, ventasBlockRow, ventasReventaCantRow] as const;
  const filaEquivalente = (equivalente: Row | undefined, propias: readonly (Row | undefined)[]): FilaEquivalente => {
    const evaluar = (mes: number, cantidades: CantidadesPlan): number | null => {
      if (!hoja || !equivalente) return null;
      const col = String.fromCharCode(65 + MONTH_COL_START + mes);
      const celda = `${col}${equivalente.fila}`;
      if (!hoja.cells?.[celda]?.content?.trim().startsWith('=')) return null;
      const porCategoria = [cantidades.sillones, cantidades.colchones, cantidades.block, cantidades.reventa];
      // Si la fórmula apunta a las filas de Ventas (p. ej. la reventa, que solo está ahí), también va la cantidad real.
      const reemplazos = new Map<string, number>();
      porCategoria.forEach((valor, k) => {
        for (const row of [filasVentas[k], propias[k]]) if (row) reemplazos.set(`${col}${row.fila}`, valor);
      });
      const nombrePropio = normalize(hoja.name);
      const leer = (nombre: string, c: string) => {
        const reemplazo = normalize(nombre) === nombrePropio ? reemplazos.get(c) : undefined;
        return reemplazo !== undefined ? String(reemplazo) : hojaDe(doc, [normalize(nombre)])?.cells?.[c]?.content;
      };
      return valorDeCelda(hoja.name ?? '', celda, leer, (raw) => (raw !== undefined && Number.isFinite(Number(raw)) ? Number(raw) : parseNumberEsAr(raw)));
    };
    const convertir = (mes: number, cantidades: CantidadesPlan) => {
      // Con todo en cero tiene que dar cero: si no, la fórmula no depende solo de las cantidades y no sirve para el real.
      const base = evaluar(mes, { sillones: 0, colchones: 0, block: 0, reventa: 0 });
      // Antes de 2027 la reventa real no suma: tampoco está en el objetivo de la planilla.
      const usadas = reventaSumaAlEq(year) ? cantidades : { ...cantidades, reventa: 0 };
      return base !== null && Math.abs(base) < 1e-6 ? evaluar(mes, usadas) : null;
    };
    return { mensual: values(equivalente), total: total(equivalente), convertir };
  };

  return {
    planEquivalente: filaEquivalente(find(rows, 0, produccionStart, 'plan de venta equivalente unidades'), filasVentas),
    produccionEquivalente: filaEquivalente(find(rows, produccionStart, facturacionStart, 'consensuado equivalente unidades'), [
      produccionSillonesRow,
      produccionColchonesRow,
      find(rows, produccionStart, facturacionStart, 'consensuado block equivalente'),
    ]),
    // La fila de Facturación quedó con el rótulo «Concensuado en $» (12/2026): se acepta, y también «Facturación equivalente
    // Unidades» si se renombra. Si tiene $ cargados a mano (formato viejo), `convertir` da null y no se usa.
    facturacionEquivalente: filaEquivalente(
      find(rows, facturacionStart, rows.length, 'facturacion equivalente unidades', 'consensuado equivalente unidades', 'concensuado en $', 'consensuado en $'),
      [facturacionSillonesRow, facturacionColchonesRow, facturacionBlockRow, find(rows, facturacionStart, rows.length, 'consensuado reventa')],
    ),
    ventas: { sillones: values(ventasSillonesRow), colchones: values(ventasColchonesRow), block: values(ventasBlockRow), reventa: values(pesosReventaRow), reventaCant: values(ventasReventaCantRow) },
    produccion: { sillones: values(produccionSillonesRow), colchones: values(produccionColchonesRow) },
    facturacionUnidades: { sillones: values(facturacionSillonesRow), colchones: values(facturacionColchonesRow), block: values(facturacionBlockRow) },
    facturacionPesos: {
      total: values(facturacionPesosRow),
      sillones: values(pesosSillonesRow),
      colchones: values(pesosColchonesRow),
      block: values(pesosBlockRow),
      reventa: values(pesosReventaRow),
    },
    totales: {
      ventas: { sillones: total(ventasSillonesRow), colchones: total(ventasColchonesRow), block: total(ventasBlockRow), reventa: total(pesosReventaRow) },
      produccion: { sillones: total(produccionSillonesRow), colchones: total(produccionColchonesRow) },
      facturacionUnidades: { sillones: total(facturacionSillonesRow), colchones: total(facturacionColchonesRow), block: total(facturacionBlockRow) },
      facturacionPesos: total(facturacionPesosRow),
      facturacionPesosCategorias: { sillones: total(pesosSillonesRow), colchones: total(pesosColchonesRow), block: total(pesosBlockRow), reventa: total(pesosReventaRow) },
    },
  };
}
