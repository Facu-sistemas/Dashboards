import { getSupabaseAdminClient } from './admin';

/**
 * Último valor calculado de cada indicador del Tablero central (tabla tablero_central_cache, docs/tablero-central-cache.sql).
 * Sirve para pintar el tablero al instante mientras se recalcula por detrás. Si la tabla no existe, todo sigue andando sin caché.
 */
export interface EntradaCache<T> {
  datos: T;
  calculadoEn: string;
}

export const claveValor = (id: string, mes: string) => `valor:${id}:${mes}`;
export const claveSerie = (id: string, mes: string) => `serie:${id}:${mes}`;

/** Todas las entradas de un mes (valores y series), indexadas por clave. */
export async function leerCacheDelMes<T = unknown>(mes: string): Promise<Record<string, EntradaCache<T>>> {
  const { data, error } = await getSupabaseAdminClient()
    .from('tablero_central_cache')
    .select('clave, datos, calculado_en')
    .like('clave', `%:${mes}`);
  if (error) {
    console.error('[tablero-central-cache]', error.message);
    return {};
  }
  const out: Record<string, EntradaCache<T>> = {};
  for (const r of data ?? []) out[r.clave as string] = { datos: r.datos as T, calculadoEn: r.calculado_en as string };
  return out;
}

/** Guarda (pisa) una entrada. Si falla, solo se loguea: la caché nunca rompe el tablero. */
export async function guardarCache(clave: string, datos: unknown): Promise<string> {
  const calculadoEn = new Date().toISOString();
  const { error } = await getSupabaseAdminClient().from('tablero_central_cache').upsert({ clave, datos, calculado_en: calculadoEn }, { onConflict: 'clave' });
  if (error) console.error('[tablero-central-cache]', error.message);
  return calculadoEn;
}

/** Borra la caché (valores y series de todos los meses) de esos indicadores: la próxima apertura los recalcula. */
export async function borrarCacheIndicadores(ids: string[]): Promise<void> {
  const db = getSupabaseAdminClient();
  for (const id of ids) {
    for (const prefijo of ['valor', 'serie']) {
      const { error } = await db.from('tablero_central_cache').delete().like('clave', `${prefijo}:${id}:%`);
      if (error) console.error('[tablero-central-cache]', error.message);
    }
  }
}
