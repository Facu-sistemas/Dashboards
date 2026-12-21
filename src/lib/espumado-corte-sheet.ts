import { withTtlCache } from '@/lib/cache';
import { BLOQUES_CATALOGO, bloqueKey } from './espumado-catalogo';

/**
 * Plan de corte de poliéster de Mai, leído en vivo de la hoja de Google «Plan. Corte Polieter» (solo lectura, la hoja tiene que estar
 * compartida por enlace). Cada día es un bloque: una fila de título («LUNES», vacío, «21/12») y debajo una fila por producto a cortar:
 *   columna A = producto, columna B = colchones, columna C = bloque que se usa, escrito como «<cantidad> <color> <medida>»
 *   (ej. «8 CELESTE 276» = 8 bloques 24 CELESTE 188 x 276).
 * Lo que no se entiende (ej. «PLACA STOCK») no se suma: vuelve en `ignoradas` para que se vea en pantalla.
 */

export const CORTE_SHEET_ID = '1aX4i573NJ2wZJ-0P4p6Ts_5ZLNJ6_oHDbCMkIEPbnTA';
export const CORTE_SHEET_TAB = 'Plan. Corte Polieter';
export const CORTE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${CORTE_SHEET_ID}/edit`;
const TTL_MS = 60_000;

export interface CorteLinea {
  fecha: string;
  producto: string;
  colchones: number;
  tipo: string;
  medida: string;
  bloques: number;
  /** Lo que decía la hoja en la columna del bloque, para auditar cómo se interpretó. */
  texto: string;
  /** Algo para revisar (ej. «+ AZUL»): se suma igual, pero queda marcado. */
  aviso?: string;
}

export interface CorteIgnorada {
  fecha: string;
  producto: string;
  texto: string;
  motivo: string;
}

export interface CorteSheet {
  lineas: CorteLinea[];
  ignoradas: CorteIgnorada[];
  /** Fechas (AAAA-MM-DD) que tienen título en la hoja. */
  fechas: string[];
}

/** Color de la hoja → tipo del catálogo. «VERDE» y «VERDE CLARO» son el 28 VERDE (B), salvo en la espuma TROPICAL (15 VERDE OSCURO). */
function tipoDe(color: string, producto: string): string | null {
  const c = color.trim().toUpperCase().replace(/\s+/g, ' ');
  if (c === 'CELESTE') return '24 CELESTE';
  if (c === 'BLANCO') return '20 BLANCO (V)';
  if (c === 'GRIS CLARO') return '18 GRIS CLARO';
  if (c === 'LILA') return '31 LILA (C)';
  if (c === 'VERDE' || c === 'VERDE CLARO') return /TROPICAL/i.test(producto) ? '15 VERDE OSCURO' : '28 VERDE (B)';
  if (c === 'VERDE OSCURO') return '15 VERDE OSCURO';
  if (c === 'AMARILLO') return '15 AMARILLO';
  if (c === 'NARANJA') return '20 NARANJA';
  if (c === 'ROSADO') return '26 ROSADO';
  if (c === 'GRIS OSCURO') return '26 GRIS OSCURO';
  return null;
}

/** Interpreta «1 VERDE 276X198», «3 CELESTE 312», «1 VERDE 276 + AZUL»… Devuelve la línea o el motivo por el que no se entiende. */
export function interpretarBloque(texto: string, producto: string): { ok: true; tipo: string; medida: string; bloques: number; aviso?: string } | { ok: false; motivo: string } {
  const m = texto.trim().match(/^(\d+)\s+([A-ZÁÉÍÓÚÑ ]+?)\s+(\d{3})\s*(.*)$/i);
  if (!m) return { ok: false, motivo: 'No tiene el formato «cantidad color medida»' };
  const bloques = Number(m[1]);
  const tipo = tipoDe(m[2]!, producto);
  if (!tipo) return { ok: false, motivo: `No se reconoce el color «${m[2]!.trim()}»` };
  const largo = m[3]!;
  const resto = m[4]!.trim();
  const ancho198 = /(^|\D)198(\D|$)/.test(resto);
  const ancho = largo === '316' || largo === '356' || ancho198 ? '198' : '188';
  const medida = `${ancho} x ${largo}`;
  if (!BLOQUES_CATALOGO.some((b) => bloqueKey(b.tipo, b.medida) === bloqueKey(tipo, medida))) {
    return { ok: false, motivo: `${tipo} no tiene la medida ${medida} en la tabla de medidas` };
  }
  const aviso = /\+/.test(resto) ? `La hoja dice «${texto.trim()}»: se sumó solo el primer bloque, revisá el resto` : undefined;
  return { ok: true, tipo, medida, bloques, aviso };
}

function parseCsv(t: string): string[][] {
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

const DIA_SEMANA = /^(LUNES|MARTES|MI[EÉ]RCOLES|JUEVES|VIERNES|S[AÁ]BADO|DOMINGO)$/i;

/** La hoja escribe «22/12» sin año: se toma el año que deja la fecha más cerca de `hoy`. */
function fechaIso(texto: string, hoy: string): string | null {
  const m = texto.trim().match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[2]);
  if (d < 1 || d > 31 || mes < 1 || mes > 12) return null;
  const ref = Date.parse(`${hoy}T00:00:00Z`);
  const anioHoy = Number(hoy.slice(0, 4));
  const candidatos = m[3]
    ? [m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])]
    : [anioHoy - 1, anioHoy, anioHoy + 1];
  let mejor: string | null = null;
  let dist = Infinity;
  for (const a of candidatos) {
    const iso = `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const t = Date.parse(`${iso}T00:00:00Z`);
    if (Number.isNaN(t) || new Date(t).getUTCDate() !== d) continue;
    if (Math.abs(t - ref) < dist) {
      dist = Math.abs(t - ref);
      mejor = iso;
    }
  }
  return mejor;
}

/** Parte la hoja (ya en filas) en líneas de corte por día. Exportada para poder probarla sin red. */
export function parsearCorte(filas: string[][], hoy: string): CorteSheet {
  const lineas: CorteLinea[] = [];
  const ignoradas: CorteIgnorada[] = [];
  const fechas = new Set<string>();
  let fecha: string | null = null;

  for (const f of filas) {
    const a = (f[0] ?? '').trim();
    const b = (f[1] ?? '').trim();
    const c = (f[2] ?? '').trim();
    if (DIA_SEMANA.test(a)) {
      fecha = fechaIso(c, hoy);
      if (fecha) fechas.add(fecha);
      continue;
    }
    if (!fecha || !a || !c) continue;
    const colchones = Math.max(0, Math.round(Number(b.replace(',', '.')) || 0));
    const r = interpretarBloque(c, a);
    if (!r.ok) {
      ignoradas.push({ fecha, producto: a, texto: c, motivo: r.motivo });
      continue;
    }
    lineas.push({ fecha, producto: a, colchones, tipo: r.tipo, medida: r.medida, bloques: r.bloques, texto: c, aviso: r.aviso });
  }
  return { lineas, ignoradas, fechas: [...fechas].sort() };
}

/** Lee la hoja en vivo (caché de 1 minuto). Si Google no responde, tira el error: quien llama decide qué mostrar. */
export async function leerCorteSheet(hoy: string): Promise<CorteSheet> {
  return withTtlCache(`espumado-corte-sheet:${hoy}`, TTL_MS, async () => {
    const url = `https://docs.google.com/spreadsheets/d/${CORTE_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(CORTE_SHEET_TAB)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Google respondió ${res.status}: la hoja de corte tiene que estar compartida por enlace`);
    const texto = await res.text();
    if (texto.trimStart().startsWith('<')) throw new Error('Google devolvió una página en vez de la hoja: revisá que esté compartida por enlace');
    return parsearCorte(parseCsv(texto), hoy);
  });
}
