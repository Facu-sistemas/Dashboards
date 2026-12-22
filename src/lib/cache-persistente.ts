import { withTtlCache } from '@/lib/cache';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';

/**
 * Caché persistente de los meses ya cerrados de Logística, en la tabla `tablero_central_cache` de Supabase (la misma del Tablero central,
 * claves `log:<mes>:<nombre>`, no terminan en ":YYYY-MM" para no mezclarse con las del tablero). La caché en memoria se pierde en cada
 * arranque en frío del servidor (Vercel) y por eso la pestaña tardaba cada vez; un mes cerrado no cambia, así que se calcula una vez.
 *
 * "Cerrado" = el mes ya terminó y, si es el anterior, pasó el día 15: los camioneros se facturan en Odoo cerca del día 10 y hasta entonces
 * los gastos del mes anterior siguen cambiando. Si algo cambia en la fuente de un mes cerrado (planilla corregida, factura tardía), el botón
 * "Forzar sincronización" descarta todo y se recalcula. Si la tabla no existe o falla, todo anda igual pero sin guardar (solo memoria).
 * Al cambiar la forma de un dato hay que cambiar el nombre (ej. `demora1` → `demora2`).
 */

export const PREFIJO_CACHE_PERSISTENTE = 'log:';

/** ¿El mes ya no va a cambiar? */
export function mesEstable(mes: string, hoy = getArgentinaTodayIso()): boolean {
  const actual = hoy.slice(0, 7);
  if (mes >= actual) return false;
  const anterior = new Date(Date.UTC(Number(actual.slice(0, 4)), Number(actual.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  return mes < anterior || Number(hoy.slice(8, 10)) > 15;
}

async function leer<T>(clave: string): Promise<T | undefined> {
  try {
    const { data, error } = await getSupabaseAdminClient().from('tablero_central_cache').select('datos').eq('clave', clave).maybeSingle();
    if (error || !data) return undefined;
    return data.datos as T;
  } catch {
    return undefined;
  }
}

async function guardar(clave: string, datos: unknown): Promise<void> {
  try {
    await getSupabaseAdminClient().from('tablero_central_cache').upsert({ clave, datos, calculado_en: new Date().toISOString() }, { onConflict: 'clave' });
  } catch {
    /* sin tabla o sin red: queda solo en memoria */
  }
}

/** Memoria + (si el mes es estable) Supabase. `nombre` incluye la versión del dato. */
export function conCachePersistente<T>(nombre: string, mes: string, ttlMemoriaMs: number, fetcher: () => Promise<T>): Promise<T> {
  const clave = `${PREFIJO_CACHE_PERSISTENTE}${mes}:${nombre}`;
  return withTtlCache(clave, ttlMemoriaMs, async () => {
    if (!mesEstable(mes)) return fetcher();
    const guardado = await leer<T>(clave);
    if (guardado !== undefined) return guardado;
    const valor = await fetcher();
    await guardar(clave, valor);
    return valor;
  });
}

/** Descarta todo lo guardado de Logística (el botón "Forzar sincronización"). */
export async function borrarCachePersistente(): Promise<void> {
  try {
    await getSupabaseAdminClient().from('tablero_central_cache').delete().like('clave', `${PREFIJO_CACHE_PERSISTENTE}%`);
  } catch {
    /* nada que borrar */
  }
}
