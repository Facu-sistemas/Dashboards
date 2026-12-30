import { INDICADORES } from './catalogo';
import type { EstadoAccion } from '@/lib/supabase/tablero-central-acciones';

/** Una acción lista para cargar, leída de una planilla. */
export interface AccionImportada {
  indicadorId: string;
  texto: string;
  estado: EstadoAccion;
  fecha: string | null;
  responsable: string | null;
}

export interface ResultadoImportacion {
  acciones: AccionImportada[];
  /** Filas que no se pudieron leer, con el motivo (número de fila tal como se ve en Excel). */
  errores: string[];
}

const CODIGO_AREA = { gen: 'GEN', com: 'COM', log: 'LOG', prod: 'PRO', adm: 'ADM' } as const;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const ESTADOS: Record<string, EstadoAccion> = { pendiente: 'pendiente', 'en curso': 'en_curso', encurso: 'en_curso', terminada: 'terminada', terminado: 'terminada', cancelada: 'cancelada', cancelado: 'cancelada' };

/** Código de cada indicador igual que en el tablero y en la descarga (COM-01, LOG-05…). */
function mapaCodigos(): Map<string, string> {
  const n: Record<string, number> = {};
  const m = new Map<string, string>();
  for (const ind of INDICADORES) {
    n[ind.area] = (n[ind.area] ?? 0) + 1;
    m.set(`${CODIGO_AREA[ind.area]}-${String(n[ind.area]).padStart(2, '0')}`, ind.id);
  }
  return m;
}

/** CSV de Excel en español o inglés: separador «;» o «,», comillas dobles, BOM y saltos de línea dentro de comillas. */
export function parsearCsv(texto: string): string[][] {
  const t = texto.replace(/^\uFEFF/, '');
  const primera = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ';' : ',';
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let entre = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (entre) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          celda += '"';
          i++;
        } else entre = false;
      } else celda += c;
    } else if (c === '"') entre = true;
    else if (c === sep) {
      fila.push(celda);
      celda = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda);
      celda = '';
      filas.push(fila);
      fila = [];
    } else celda += c;
  }
  if (celda !== '' || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas.filter((f) => f.some((c) => c.trim() !== ''));
}

/** dd/mm/aaaa (con o sin « (vencida)») o aaaa-mm-dd → aaaa-mm-dd; null si no es una fecha válida. */
export function fechaAIso(v: string): string | null {
  const s = v.replace(/\(.*?\)/g, '').trim();
  let y: number, m: number, d: number;
  const ar = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ar) [d, m, y] = [Number(ar[1]), Number(ar[2]), Number(ar[3])];
  else if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else return null;
  const f = new Date(Date.UTC(y, m - 1, d));
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Lee una matriz (primera fila = títulos) con el mismo formato que la descarga:
 * Código · Indicador · Área · Acción · Responsable · Estado · Fecha. Los títulos se buscan por nombre, así que el orden de las
 * columnas no importa y sobran las que no se usan. Solo hacen falta «Código» (o «Indicador») y «Acción».
 */
export function leerFilasAcciones(matriz: string[][]): ResultadoImportacion {
  const out: ResultadoImportacion = { acciones: [], errores: [] };
  if (matriz.length === 0) return { acciones: [], errores: ['El archivo está vacío.'] };
  const cab = matriz[0]!.map(norm);
  const col = (...nombres: string[]) => cab.findIndex((c) => nombres.includes(c));
  const iCod = col('codigo', 'cod');
  const iInd = col('indicador');
  const iTexto = col('accion', 'descripcion', 'actividad');
  const iResp = col('responsable');
  const iEstado = col('estado');
  const iFecha = col('fecha', 'fecha de compromiso', 'fecha compromiso', 'fecha fin', 'para el');
  if (iTexto < 0 || (iCod < 0 && iInd < 0)) return { acciones: [], errores: ['No encuentro las columnas. Hacen falta «Código» (o «Indicador») y «Acción»; lo más fácil es partir de la descarga del CSV.'] };
  const porCodigo = mapaCodigos();
  // También sin el «(acumulado)» del final: así entran los planes bajados antes de ese cambio de nombre.
  const porNombre = new Map(INDICADORES.flatMap((i) => [i.nombre, i.nombre.replace(' (acumulado)', '')].map((n) => [norm(n), i.id] as const)));
  const celda = (f: string[], i: number) => (i >= 0 ? (f[i] ?? '').trim() : '');
  matriz.slice(1).forEach((f, k) => {
    const nro = k + 2;
    const texto = celda(f, iTexto);
    if (!texto) return; // fila sin acción: se ignora, no es un error
    const cod = celda(f, iCod).toUpperCase();
    const indicadorId = (cod && porCodigo.get(cod)) || porNombre.get(norm(celda(f, iInd)));
    if (!indicadorId) return void out.errores.push(`Fila ${nro}: no reconozco el indicador (${cod || celda(f, iInd) || 'vacío'}).`);
    if (texto.length > 1000) return void out.errores.push(`Fila ${nro}: la acción supera los 1000 caracteres.`);
    const estadoTxt = celda(f, iEstado);
    const estado = estadoTxt ? ESTADOS[norm(estadoTxt)] : 'pendiente';
    if (!estado) return void out.errores.push(`Fila ${nro}: estado «${estadoTxt}» no válido (Pendiente, En curso, Terminada o Cancelada).`);
    const fechaTxt = celda(f, iFecha);
    const fecha = fechaTxt ? fechaAIso(fechaTxt) : null;
    if (fechaTxt && !fecha) return void out.errores.push(`Fila ${nro}: fecha «${fechaTxt}» no válida (usá dd/mm/aaaa).`);
    out.acciones.push({ indicadorId, texto, estado, fecha, responsable: celda(f, iResp).slice(0, 120) || null });
  });
  if (out.acciones.length === 0 && out.errores.length === 0) out.errores.push('No encontré ninguna fila con una acción cargada.');
  return out;
}
