import { getSupabaseAdminClient } from './admin';

/**
 * Aviso de quiebre de insumos (Compras). Tablas creadas a mano en Supabase, RLS default-deny,
 * acceso solo vía /api. Si no existen, las lecturas devuelven vacío (la pantalla usa la foto del código) y avisan.
 */
export interface EstadoGuardado {
  datos: unknown;
  actualizadoPor: string | null;
  actualizadoEn: string;
}

export async function leerEstadoAviso(): Promise<EstadoGuardado | null> {
  const { data, error } = await getSupabaseAdminClient().from('aviso_quiebre_estado').select('datos, actualizado_por, updated_at').eq('id', 1).maybeSingle();
  if (error) {
    console.error('[aviso-quiebre-estado]', error.message);
    return null;
  }
  return data ? { datos: data.datos, actualizadoPor: data.actualizado_por, actualizadoEn: data.updated_at } : null;
}

export async function guardarEstadoAviso(datos: unknown, usuario: string): Promise<void> {
  const { error } = await getSupabaseAdminClient()
    .from('aviso_quiebre_estado')
    .upsert({ id: 1, datos, actualizado_por: usuario, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

/** Equivalencias SKU del aviso -> product.product de Odoo (0 = ya no existe). Tabla: aviso_quiebre_equivalencias. */
export async function leerEquivalenciasAviso(): Promise<{ disponible: boolean; mapa: Map<string, number> }> {
  const { data, error } = await getSupabaseAdminClient().from('aviso_quiebre_equivalencias').select('sku, product_id').limit(5000);
  if (error) {
    console.error('[aviso-quiebre-equivalencias]', error.message);
    return { disponible: false, mapa: new Map() };
  }
  return { disponible: true, mapa: new Map((data ?? []).map((r) => [String(r.sku), Number(r.product_id)])) };
}

/** productId null = borrar la equivalencia (vuelve a "pendiente"). */
export async function guardarEquivalenciaAviso(sku: string, productId: number | null, usuario: string): Promise<void> {
  const db = getSupabaseAdminClient();
  const { error } =
    productId === null
      ? await db.from('aviso_quiebre_equivalencias').delete().eq('sku', sku)
      : await db.from('aviso_quiebre_equivalencias').upsert({ sku, product_id: productId, actualizado_por: usuario, updated_at: new Date().toISOString() }, { onConflict: 'sku' });
  if (error) throw new Error(error.message);
}

/** Estado de gestión de un insumo (compartido). Sin fila = sin gestionar. Tabla: aviso_quiebre_gestion. */
export interface Gestion {
  sku: string;
  estado: 'en_gestion' | 'resuelto';
  nota: string;
  usuario: string;
  en: string;
}

export async function leerGestion(version: string): Promise<{ disponible: boolean; items: Gestion[] }> {
  const { data, error } = await getSupabaseAdminClient().from('aviso_quiebre_gestion').select('sku, estado, nota, usuario, updated_at').eq('version', version);
  if (error) {
    console.error('[aviso-quiebre-gestion]', error.message);
    return { disponible: false, items: [] };
  }
  return { disponible: true, items: (data ?? []).map((r) => ({ sku: r.sku, estado: r.estado, nota: r.nota ?? '', usuario: r.usuario, en: r.updated_at })) };
}

/** estado null = volver a "sin gestionar" (borra la fila). */
export async function guardarGestion(version: string, sku: string, estado: 'en_gestion' | 'resuelto' | null, nota: string, usuario: string): Promise<void> {
  const db = getSupabaseAdminClient();
  const { error } =
    estado === null
      ? await db.from('aviso_quiebre_gestion').delete().eq('version', version).eq('sku', sku)
      : await db.from('aviso_quiebre_gestion').upsert({ version, sku, estado, nota, usuario, updated_at: new Date().toISOString() }, { onConflict: 'version,sku' });
  if (error) throw new Error(error.message);
}
