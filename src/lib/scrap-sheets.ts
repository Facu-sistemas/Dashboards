import { withTtlCache } from '@/lib/cache';

/**
 * Scrap (PRO-01) de las dos hojas de Google que carga Producción, leídas en vivo y solo lectura (tienen que estar compartidas por enlace):
 *  - Madera: pestaña «Desperdicio». Una fila por pesada con los kg de listones y de placas, más los factores de conversión.
 *  - Poliéster: hoja «Histórico desperdicio». Una fila por mes: kg de desperdicio y kg consumidos de cada tipo (Amarillo, Azul, Rosado/Gris, Naranja).
 * Las hojas no traen los títulos de las columnas en el CSV, así que el orden está fijo acá (verificado contra los porcentajes que calcula la hoja).
 */

export const MADERA_SHEET_ID = '15vFrXh-2QqWyBlZwetYJVSZeW3yiTQ7OtLdgTpDMLSk';
export const MADERA_SHEET_TAB = 'Desperdicio';
export const MADERA_SHEET_URL = `https://docs.google.com/spreadsheets/d/${MADERA_SHEET_ID}/edit`;
export const POLIESTER_SHEET_ID = '1JhXlyw1CDaOjj0lSMcVz-Ndg5qKkxTLZIKcOPU2wILs';
export const POLIESTER_SHEET_TAB = 'Histórico desperdicio';
export const POLIESTER_SHEET_URL = `https://docs.google.com/spreadsheets/d/${POLIESTER_SHEET_ID}/edit`;
const TTL_MS = 60_000;

export const TIPOS_POLIESTER = ['Amarillo', 'Azul', 'Rosado/Gris', 'Naranja'] as const;

export interface MaderaDia {
  /** AAAA-MM-DD. Si la hoja tiene varias pesadas el mismo día, se suman. */
  fecha: string;
  /** Desperdicio de listones en kg. */
  listonesKg: number;
  /** Desperdicio de placas (chapadur y MDF) en kg. */
  placasKg: number;
}

/** Kg por m² de cada placa, de la tabla «Placas» de la hoja. */
export interface PesosPlacas {
  chapadur: number;
  mdf15: number;
  mdf9: number;
}

export interface Madera {
  dias: MaderaDia[];
  /** Peso de 1 pie² de listón: con esto la hoja pasa los kg de desperdicio a pie². */
  kgPorPie2: number;
  kgPorM2: PesosPlacas;
}

export interface PoliesterMes {
  mes: string;
  /** Desperdicio y consumo en kg, en el orden de TIPOS_POLIESTER. */
  desperdicioKg: number[];
  consumoKg: number[];
}

/** Consumo de madera de Odoo en un día: pie² de listones y kg de placas (chapadur y MDF, de m² a kg con la tabla de la hoja). */
export interface ConsumoMaderaDia {
  fecha: string;
  pie2: number;
  placasKg: number;
  /** pie² consumidos de cada listón ese día, por medida (ej. «1x2 · 0,80 m»). */
  listones?: Record<string, number>;
}

export interface ScrapSheets {
  madera: Madera;
  /** Consumo de madera por día, de Odoo. Vacío si Odoo no respondió. */
  consumoMadera: ConsumoMaderaDia[];
  poliester: PoliesterMes[];
  /** true si el consumo (pie², kg) viene de Odoo; false si Odoo no respondió y se usa lo que haya cargado a mano en las hojas. */
  consumoDeOdoo?: boolean;
  avisoConsumo?: string;
  /** Algo raro en las hojas (ej. cambió el nombre de una pestaña). */
  avisoHojas?: string;
}

/** «85,9» → 85.9; «12,2%» → 12.2; vacío o texto → null. */
export function numero(t: string | undefined): number | null {
  const s = (t ?? '').trim().replace('%', '').replace(/\./g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** «12/2026» → 2026-12; «1/07/2026» y «18/12/2026» → solo el mes. */
function mesDe(t: string): string | null {
  const m = t.trim().match(/^(?:\d{1,2}\/)?(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const mes = Number(m[1]);
  return mes >= 1 && mes <= 12 ? `${m[2]}-${String(mes).padStart(2, '0')}` : null;
}

function diaDe(t: string): string | null {
  const m = t.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[2]);
  if (d < 1 || d > 31 || mes < 1 || mes > 12) return null;
  return `${m[3]}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseCsv(t: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"' && t[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

/** «1,18 kg» → 1.18 */
function conUnidad(t: string | undefined): number | null {
  const m = (t ?? '').match(/\d[\d.,]*/);
  return m ? numero(m[0]) : null;
}

/**
 * Hoja de madera (pestaña «Desperdicio»): una fila por pesada, A = fecha, B = kg de listones, C = kg de placas (chapadur y MDF).
 * A la derecha (columnas H e I) están los factores de conversión: peso de 1 pie² de listón y kg por m² de cada placa.
 * El consumo no está en la hoja: sale de Odoo.
 */
export function parsearMadera(filas: string[][]): Madera {
  const porDia = new Map<string, MaderaDia>();
  let kgPorPie2 = 1.18;
  const kgPorM2: PesosPlacas = { chapadur: 3.07, mdf15: 10.64, mdf9: 7.06 };
  for (const f of filas) {
    const rotulo = (f[7] ?? '').trim().toLowerCase();
    const valor = conUnidad(f[8]);
    if (valor != null) {
      if (rotulo.startsWith('peso de 1 pie')) kgPorPie2 = valor;
      else if (rotulo.startsWith('chapadur')) kgPorM2.chapadur = valor;
      else if (rotulo.startsWith('mdf 15')) kgPorM2.mdf15 = valor;
      else if (rotulo.startsWith('mdf 9')) kgPorM2.mdf9 = valor;
    }
    const fecha = diaDe(f[0] ?? '');
    if (!fecha) continue;
    const d = porDia.get(fecha) ?? { fecha, listonesKg: 0, placasKg: 0 };
    d.listonesKg += numero(f[1]) ?? 0;
    d.placasKg += numero(f[2]) ?? 0;
    porDia.set(fecha, d);
  }
  return { dias: [...porDia.values()].sort((x, y) => x.fecha.localeCompare(y.fecha)), kgPorPie2, kgPorM2 };
}

/** Hoja de poliéster: las filas de datos empiezan con la fecha del mes (1/07/2026); B..E = desperdicio kg, F..I = consumo kg, por tipo. */
export function parsearPoliester(filas: string[][]): PoliesterMes[] {
  const out: PoliesterMes[] = [];
  for (const f of filas) {
    const mes = diaDe(f[0] ?? '') ? mesDe(f[0]!) : null;
    if (!mes || out.some((x) => x.mes === mes)) continue;
    const cols = (desde: number) => TIPOS_POLIESTER.map((_, i) => numero(f[desde + i]) ?? 0);
    out.push({ mes, desperdicioKg: cols(1), consumoKg: cols(5) });
  }
  return out.sort((x, y) => x.mes.localeCompare(y.mes));
}

async function bajarHoja(id: string, hoja: string): Promise<string[][]> {
  const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(hoja)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Google respondió ${res.status} al leer la hoja «${hoja}»: tiene que estar compartida por enlace`);
  const texto = await res.text();
  if (texto.trimStart().startsWith('<')) throw new Error(`Google devolvió una página en vez de la hoja «${hoja}»: revisá que esté compartida por enlace`);
  return parseCsv(texto);
}

/** Lee las dos hojas en vivo (caché de 1 minuto). Si Google no responde, tira el error. */
export async function leerScrapSheets(): Promise<ScrapSheets> {
  return withTtlCache('scrap-sheets', TTL_MS, async () => {
    const [madera, poliester] = await Promise.all([bajarHoja(MADERA_SHEET_ID, MADERA_SHEET_TAB), bajarHoja(POLIESTER_SHEET_ID, POLIESTER_SHEET_TAB)]);
    const m = parsearMadera(madera);
    const p = parsearPoliester(poliester);
    const avisos = [
      m.dias.length === 0 ? `La hoja de madera no tiene pesadas: revisá que la pestaña se siga llamando «${MADERA_SHEET_TAB}».` : '',
      p.length === 0 ? `La hoja de poliéster no tiene meses: revisá que la pestaña se siga llamando «${POLIESTER_SHEET_TAB}».` : '',
    ].filter(Boolean);
    return { madera: m, consumoMadera: [], poliester: p, avisoHojas: avisos.length ? avisos.join(' ') : undefined };
  });
}
