import { getSupabaseAdminClient } from './admin';

/** Marcas manuales de "discontinuado" por insumo (true = discontinuado, false = no, aunque esté archivado). Tabla: docs/inventario-discontinuados.sql. */
export async function leerDiscontinuados(): Promise<{ disponible: boolean; mapa: Map<string, boolean> }> {
  const { data, error } = await getSupabaseAdminClient().from('inventario_discontinuados').select('sku, discontinuado').limit(5000);
  if (error) {
    console.error('[inventario-discontinuados]', error.message);
    return { disponible: false, mapa: new Map() };
  }
  return { disponible: true, mapa: new Map((data ?? []).map((r) => [String(r.sku), !!r.discontinuado])) };
}

/** discontinuado null = borrar la marca manual (vuelve al criterio por defecto). */
export async function guardarDiscontinuado(sku: string, discontinuado: boolean | null, usuario: string): Promise<void> {
  const db = getSupabaseAdminClient();
  const { error } =
    discontinuado === null
      ? await db.from('inventario_discontinuados').delete().eq('sku', sku)
      : await db.from('inventario_discontinuados').upsert({ sku, discontinuado, actualizado_por: usuario, updated_at: new Date().toISOString() }, { onConflict: 'sku' });
  if (error) throw new Error(error.message);
}
