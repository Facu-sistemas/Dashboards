import { searchRead } from './client';
import { OdooError } from './types';
import { desplazarFormula, type CambioHoja } from './formula-desplazar';

/**
 * Generic reader for Odoo's embedded-spreadsheet ("Tableros"/Dashboards)
 * feature. These aren't real business models — they're a `spreadsheet.dashboard`
 * record whose `spreadsheet_snapshot` field holds a base64-encoded, otherwise
 * PLAIN (uncompressed) JSON blob in Odoo's internal o-spreadsheet format:
 * `{sheets: [{name, cells: {A1: {content: "..."}, ...}}]}`. This is
 * undocumented/internal, not a stable public API — confirmed live against
 * `spreadsheet.dashboard` id 37 (see odoo/carpinteria.ts) and id 39
 * (Medidas_multicorte). If parsing ever breaks after an Odoo upgrade,
 * re-verify by reading `spreadsheet_snapshot` on the record directly and
 * checking the cell shape hasn't changed.
 */

export interface SheetCell {
  content?: string;
}

export interface Sheet {
  id?: string;
  name?: string;
  cells?: Record<string, SheetCell>;
}

export interface SheetDoc {
  sheets: Sheet[];
  /** id (uuid) de la última revisión que ya incluye este snapshot. */
  revisionId?: string;
}

/**
 * No caching here on purpose (see odoo/carpinteria.ts): a page refresh must
 * always reflect the latest edits made in Odoo, and this is a single-row,
 * single-field read — cheap enough to hit Odoo fresh every time.
 */
export async function fetchSpreadsheetSnapshot(dashboardId: number, label: string): Promise<SheetDoc> {
  const records = await searchRead<{ spreadsheet_snapshot: string }>({
    model: 'spreadsheet.dashboard',
    domain: [['id', '=', dashboardId]],
    fields: ['spreadsheet_snapshot'],
    limit: 1,
  });
  const snapshot = records[0]?.spreadsheet_snapshot;
  if (!snapshot) {
    throw new OdooError(`No se encontró "${label}" en Odoo (spreadsheet.dashboard id=${dashboardId})`);
  }
  return decodeSnapshot(snapshot, label);
}

/**
 * Some `spreadsheet.dashboard` records (e.g. id 40, "Reunión de equipo de
 * gestión") never populate their own `spreadsheet_snapshot` — confirmed
 * live (2026-09): it reads `false` even though the dashboard has real,
 * manually-typed content. The content only becomes a static, formula-free
 * blob on `spreadsheet.dashboard.share` (Odoo's "share this dashboard"
 * feature) — its `spreadsheet_binary_data` field, NOT `spreadsheet_snapshot`
 * (also false there). Read the MOST RECENT share for the given dashboard
 * (whoever maintains the dashboard re-shares it to "freeze" a new copy —
 * there is no live/formula read path for this kind of dashboard), rather
 * than a hardcoded access_token, since the token rotates each time a new
 * share is created.
 */
export async function fetchLatestDashboardShareSnapshot(dashboardId: number, label: string): Promise<SheetDoc> {
  const records = await searchRead<{ spreadsheet_binary_data: string; spreadsheet_snapshot: string; spreadsheet_data: string }>({
    model: 'spreadsheet.dashboard.share',
    domain: [['dashboard_id', '=', dashboardId]],
    fields: ['spreadsheet_binary_data', 'spreadsheet_snapshot', 'spreadsheet_data'],
    order: 'id desc',
    limit: 1,
  });
  const record = records[0];
  const raw = record?.spreadsheet_snapshot || record?.spreadsheet_binary_data || record?.spreadsheet_data;
  if (!raw) {
    throw new OdooError(`No se encontró "${label}" en Odoo (spreadsheet.dashboard.share para dashboard_id=${dashboardId}) — hace falta generar un share del tablero en Odoo al menos una vez`);
  }
  return decodeSnapshot(raw, label);
}

/**
 * Lee el contenido VIVO del tablero (su propio `spreadsheet_snapshot`, que
 * Odoo regraba cada vez que alguien edita y cierra el tablero — confirmado en
 * vivo 2026-10-07 para id 40, donde el share congelado del 09-29 tenía valores
 * viejos). Si el tablero nunca populó su snapshot (caso anterior, cuando venía
 * `false`) cae al share más reciente.
 */
export async function fetchDashboardSnapshotOrLatestShare(dashboardId: number, label: string): Promise<SheetDoc> {
  const records = await searchRead<{ spreadsheet_snapshot: string | false }>({
    model: 'spreadsheet.dashboard',
    domain: [['id', '=', dashboardId]],
    fields: ['spreadsheet_snapshot'],
    limit: 1,
  });
  const snapshot = records[0]?.spreadsheet_snapshot;
  if (snapshot) {
    const doc = decodeSnapshot(snapshot, label);
    if (doc.sheets[0]?.cells) {
      await applyPendingRevisions(doc, dashboardId);
      return doc;
    }
  }
  return fetchLatestDashboardShareSnapshot(dashboardId, label);
}

type RevisionRow = {
  revision_id: string;
  commands: string;
};

interface SheetCommand {
  type: string;
  sheetId?: string;
  sheetIdTo?: string;
  sheetNameTo?: string;
  name?: string;
  newName?: string;
  col?: number;
  row?: number;
  content?: string;
  target?: { left: number; right: number; top: number; bottom: number }[];
  dimension?: 'ROW' | 'COL';
  position?: 'before' | 'after';
  base?: number;
  quantity?: number;
  elements?: number[];
}

/** Corre las celdas de `sheet` cuya fila/columna es >= `desde` (`cantidad` negativa = hacia arriba o la izquierda). */
function desplazarCeldas(sheet: Sheet, dimension: 'ROW' | 'COL', desde: number, cantidad: number): void {
  const nuevas: Record<string, SheetCell> = {};
  for (const [key, cell] of Object.entries(sheet.cells ?? {})) {
    const m = /^([A-Z]+)(\d+)$/.exec(key);
    if (!m) continue;
    let col = colLetterToIndex(m[1]!);
    let row = Number(m[2]) - 1;
    if (dimension === 'ROW' && row >= desde) row += cantidad;
    if (dimension === 'COL' && col >= desde) col += cantidad;
    nuevas[`${indexToColLetter(col)}${row + 1}`] = cell;
  }
  sheet.cells = nuevas;
}

/** Corrige en todo el documento las fórmulas que apuntan a `sheet` después de insertar o borrar filas/columnas en ella. */
function desplazarFormulas(doc: SheetDoc, sheet: Sheet, cambio: CambioHoja): void {
  const nombre = (sheet.name ?? '').trim().toLowerCase();
  for (const otra of doc.sheets) {
    for (const [key, cell] of Object.entries(otra.cells ?? {})) {
      if (!cell.content?.trim().startsWith('=')) continue;
      const content = desplazarFormula(cell.content, cambio, (h) => (h === null ? otra === sheet : h.trim().toLowerCase() === nombre));
      if (content !== cell.content) otra.cells![key] = { ...cell, content };
    }
  }
}

/** Borra las filas/columnas `elementos` de `sheet` y corre lo que había después. */
function quitarElementos(doc: SheetDoc, sheet: Sheet, dimension: 'ROW' | 'COL', elementos: number[]): void {
  for (const e of [...elementos].sort((a, b) => b - a)) {
    for (const key of Object.keys(sheet.cells ?? {})) {
      const m = /^([A-Z]+)(\d+)$/.exec(key);
      if (!m) continue;
      const idx = dimension === 'ROW' ? Number(m[2]) - 1 : colLetterToIndex(m[1]!);
      if (idx === e) delete sheet.cells![key];
    }
    desplazarCeldas(sheet, dimension, e + 1, -1);
    desplazarFormulas(doc, sheet, { dimension, indice: e, cantidad: -1 });
  }
}


/**
 * Odoo NO regraba `spreadsheet_snapshot` en cada edición: mientras alguien
 * edita el tablero, los cambios quedan como revisiones (`spreadsheet.revision`,
 * una por cambio) y el snapshot recién se actualiza cuando Odoo lo decide.
 * Confirmado en vivo (2026-12-02): cargando objetivos 2027 en el tablero 40, el
 * snapshot seguía con los valores viejos y 43 revisiones pendientes. Acá se
 * aplican esas revisiones (las posteriores a `doc.revisionId`) sobre el
 * snapshot para ver lo mismo que se ve en pantalla. Soporta lo que usa la
 * carga de objetivos: UPDATE_CELL, DELETE_CONTENT, CLEAR_CELL y deshacer/
 * rehacer; el resto (bordes, formato, estilos) no cambia valores y se ignora.
 * Si aparece un comando que mueve filas/columnas/hojas, los números de celda
 * dejan de ser confiables: se avisa por consola.
 */
async function applyPendingRevisions(doc: SheetDoc, dashboardId: number): Promise<void> {
  let revisions: RevisionRow[];
  try {
    revisions = await searchRead<RevisionRow>({
      model: 'spreadsheet.revision',
      domain: [['res_model', '=', 'spreadsheet.dashboard'], ['res_id', '=', dashboardId]],
      fields: ['revision_id', 'commands'],
      order: 'id asc',
      limit: 5000,
    });
  } catch (err) {
    console.warn('[spreadsheet-snapshot] no se pudieron leer las revisiones pendientes; se usa solo el snapshot', err);
    return;
  }
  const lastIncluded = doc.revisionId ? revisions.findIndex((r) => r.revision_id === doc.revisionId) : -1;
  const pending = revisions.slice(lastIncluded + 1);
  if (pending.length === 0) return;

  const undone = new Set<string>();
  const parsed: { id: string; commands: SheetCommand[] }[] = [];
  for (const rev of pending) {
    let body: { type?: string; commands?: SheetCommand[]; undoneRevisionId?: string; redoneRevisionId?: string };
    try {
      body = JSON.parse(rev.commands);
    } catch {
      continue;
    }
    if (body.type === 'REVISION_UNDONE' && body.undoneRevisionId) undone.add(body.undoneRevisionId);
    else if (body.type === 'REVISION_REDONE' && body.redoneRevisionId) undone.delete(body.redoneRevisionId);
    else if (Array.isArray(body.commands)) parsed.push({ id: rev.revision_id, commands: body.commands });
  }

  const STRUCTURAL = new Set(['MOVE_COLUMNS_ROWS']);
  // Una hoja creada o duplicada DESPUÉS del último snapshot todavía no está en `doc.sheets`: sus ediciones se ignoran. Antes caían
  // sobre la primera hoja y la pisaban (15/12/2026: armar la hoja "2026" rompió «Gerencia General» en la web). Solo si el snapshot
  // viejo no trae ids de hoja se usa la primera.
  const conIds = doc.sheets.some((sh) => (sh as { id?: string }).id !== undefined);
  const sheetOf = (sheetId: string | undefined) => {
    const hoja = doc.sheets.find((sh) => (sh as { id?: string }).id === sheetId);
    if (hoja) return hoja;
    return conIds && sheetId !== undefined ? undefined : doc.sheets[0];
  };
  for (const rev of parsed) {
    if (undone.has(rev.id)) continue;
    for (const cmd of rev.commands) {
      // Hojas nuevas, duplicadas, renombradas o borradas, y filas/columnas agregadas o quitadas: se reproducen para que lo que
      // se ve en Odoo (por ejemplo una hoja "2026" recién armada) lo vea también la web sin esperar al próximo snapshot.
      if (cmd.type === 'CREATE_SHEET' && cmd.sheetId) {
        doc.sheets.push({ id: cmd.sheetId, name: cmd.name ?? '', cells: {} });
        continue;
      }
      if (cmd.type === 'DUPLICATE_SHEET' && cmd.sheetId && cmd.sheetIdTo) {
        const origen = doc.sheets.find((sh) => sh.id === cmd.sheetId);
        doc.sheets.push({ id: cmd.sheetIdTo, name: cmd.sheetNameTo ?? '', cells: origen?.cells ? structuredClone(origen.cells) : {} });
        continue;
      }
      if (cmd.type === 'RENAME_SHEET' && cmd.sheetId) {
        const hoja = doc.sheets.find((sh) => sh.id === cmd.sheetId);
        if (hoja) hoja.name = cmd.name ?? cmd.newName ?? hoja.name;
        continue;
      }
      if (cmd.type === 'DELETE_SHEET' && cmd.sheetId) {
        const i = doc.sheets.findIndex((sh) => sh.id === cmd.sheetId);
        if (i >= 0) doc.sheets.splice(i, 1);
        continue;
      }
      if (cmd.type === 'ADD_COLUMNS_ROWS' && cmd.dimension && cmd.base !== undefined && cmd.quantity) {
        const hoja = sheetOf(cmd.sheetId);
        const indice = cmd.position === 'after' ? cmd.base + 1 : cmd.base;
        if (hoja) {
          desplazarCeldas(hoja, cmd.dimension, indice, cmd.quantity);
          desplazarFormulas(doc, hoja, { dimension: cmd.dimension, indice, cantidad: cmd.quantity });
        }
        continue;
      }
      if (cmd.type === 'REMOVE_COLUMNS_ROWS' && cmd.dimension && cmd.elements) {
        const hoja = sheetOf(cmd.sheetId);
        if (hoja) quitarElementos(doc, hoja, cmd.dimension, cmd.elements);
        continue;
      }
      const sheet = sheetOf(cmd.sheetId);
      if (!sheet) continue;
      sheet.cells ??= {};
      if (cmd.type === 'UPDATE_CELL' && cmd.col !== undefined && cmd.row !== undefined) {
        if (!('content' in cmd)) continue; // solo cambió estilo/formato
        const key = `${indexToColLetter(cmd.col)}${cmd.row + 1}`;
        if (cmd.content === undefined || cmd.content === '') delete sheet.cells[key];
        else sheet.cells[key] = { ...sheet.cells[key], content: cmd.content };
      } else if (cmd.type === 'CLEAR_CELL' && cmd.col !== undefined && cmd.row !== undefined) {
        delete sheet.cells[`${indexToColLetter(cmd.col)}${cmd.row + 1}`];
      } else if (cmd.type === 'DELETE_CONTENT' && cmd.target) {
        for (const z of cmd.target) {
          for (let r = z.top; r <= z.bottom; r++) for (let c = z.left; c <= z.right; c++) delete sheet.cells[`${indexToColLetter(c)}${r + 1}`];
        }
      } else if (STRUCTURAL.has(cmd.type)) {
        console.warn(`[spreadsheet-snapshot] revisión con ${cmd.type} en el tablero ${dashboardId}: las posiciones de celda pueden estar corridas hasta que Odoo regrabe el snapshot`);
      }
    }
  }
}

/** write_date (UTC, "YYYY-MM-DD HH:mm:ss") de un tablero — para mostrar cuándo se editó por última vez. */
export async function getDashboardWriteDate(dashboardId: number): Promise<string | null> {
  const records = await searchRead<{ write_date: string }>({
    model: 'spreadsheet.dashboard',
    domain: [['id', '=', dashboardId]],
    fields: ['write_date'],
    limit: 1,
  });
  return records[0]?.write_date ?? null;
}

function decodeSnapshot(raw: string, label: string): SheetDoc {
  let doc: SheetDoc;
  try {
    doc = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as SheetDoc;
  } catch (err) {
    throw new OdooError(`No se pudo leer "${label}" (formato inesperado) — puede haber cambiado tras una actualización de Odoo`, err);
  }
  if (!Array.isArray(doc.sheets)) {
    throw new OdooError(`No se pudo leer "${label}" (formato inesperado) — puede haber cambiado tras una actualización de Odoo`);
  }
  return doc;
}

export function colLetterToIndex(letters: string): number {
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Parses one sheet with a header row (row 1 = column names) into an array of
 * plain objects keyed by the (lowercased, trimmed) header text — for tables
 * like `base_de_datos_colchones`/`base_de_datos_block` where columns aren't
 * fixed letters (unlike the Bom_liston sheet in odoo/carpinteria.ts, which
 * has hardcoded column letters and doesn't use this).
 */
export function parseHeaderedSheet(doc: SheetDoc, sheetName: string, label: string): Record<string, string>[] {
  const sheet = doc.sheets.find((s) => s.name === sheetName);
  if (!sheet?.cells) {
    throw new OdooError(`No se encontró la hoja "${sheetName}" en "${label}"`);
  }
  const cells = sheet.cells;

  const headerByCol = new Map<number, string>();
  let maxCol = -1;
  let maxRow = 1;
  for (const key of Object.keys(cells)) {
    const match = /^([A-Z]+)(\d+)$/.exec(key);
    if (!match) continue;
    const col = colLetterToIndex(match[1]!);
    const row = Number(match[2]);
    if (row === 1) {
      const header = cells[key]?.content?.trim().toLowerCase();
      if (header) {
        headerByCol.set(col, header);
        maxCol = Math.max(maxCol, col);
      }
    }
    maxRow = Math.max(maxRow, row);
  }
  if (headerByCol.size === 0) {
    throw new OdooError(`No se pudo leer el encabezado de la hoja "${sheetName}" en "${label}"`);
  }

  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= maxRow; r++) {
    const rowObj: Record<string, string> = {};
    let hasValue = false;
    for (let c = 0; c <= maxCol; c++) {
      const header = headerByCol.get(c);
      if (!header) continue;
      const colLetters = indexToColLetter(c);
      const content = cells[`${colLetters}${r}`]?.content?.trim();
      if (content) hasValue = true;
      rowObj[header] = content ?? '';
    }
    if (hasValue) rows.push(rowObj);
  }
  return rows;
}

function indexToColLetter(index: number): string {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}
