import { withTtlCache } from '@/lib/cache';
import { parseCsv } from '@/lib/rrhh-sheet';

/**
 * Lectura (solo lectura) de la planilla "REGISTRO DE CARGAS" de logística, por export CSV (es pública con el enlace, igual que las
 * otras planillas del proyecto). Qué camión llevó qué remito, los km, las tarifas y las capacidades NO están en Odoo.
 */
const SHEET_ID = '1S1MWqVv5pXdlEqaCT085xIBWUc_arDQpXxlOYMLtvyQ';
export const GID_PLANILLA = {
  cargas: '0',
  pedidos: '1416148520',
  ajustes: '485396458',
  camiones: '1550715869',
  proveedor: '930966224',
  fleteClientes: '700034448',
} as const;
const SHEET_TTL_MS = 5 * 60_000;

/** Pestaña como lista de filas { encabezado: texto }. */
export async function leerPestanaPlanilla(gid: string): Promise<Record<string, string>[]> {
  return withTtlCache(`logistica:planilla:${gid}`, SHEET_TTL_MS, async () => {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`);
    if (!res.ok) throw new Error(`No se pudo leer la planilla de cargas (Google respondió ${res.status}). ¿Sigue compartida con "cualquiera con el enlace"?`);
    const text = await res.text();
    if (text.trimStart().startsWith('<')) throw new Error('Google no devolvió datos de la planilla de cargas: revisá que siga compartida con "cualquiera con el enlace".');
    const [head, ...rows] = parseCsv(text);
    const cols = (head ?? []).map((h) => h.trim());
    return rows
      .filter((r) => r.some((c) => c.trim() !== ''))
      .map((r) => {
        const o: Record<string, string> = {};
        cols.forEach((c, i) => {
          if (c) o[c] = (r[i] ?? '').trim();
        });
        return o;
      });
  });
}

/** "10/12/2026" → "2026-12-10"; null si no es una fecha. */
export function fechaIso(s: string | undefined): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s ?? '').trim());
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
}
