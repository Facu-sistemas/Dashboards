// Precios de compra editados en la web por insumo y rol (principal / respaldo). Tabla: docs/plan-compras-precios.sql.
// Si la tabla no existe, se usan los precios de Odoo y no se puede editar.
import { getSupabaseAdminClient } from './admin';

export type RolPrecio = 'principal' | 'respaldo';

export interface PrecioEditado {
  productId: number;
  rol: RolPrecio;
  proveedor: string;
  precio: number;
  moneda: 'ARS' | 'USD';
  motivo: string;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
}

type Fila = { product_id: number; rol: string; proveedor: string; precio: number | string; moneda: string; motivo: string; actualizado_por: string | null; updated_at: string | null };

export async function leerPreciosEditados(): Promise<{ disponible: boolean; precios: PrecioEditado[] }> {
  const { data, error } = await getSupabaseAdminClient().from('plan_compras_precios').select('*').limit(5000);
  if (error) {
    console.error('[plan-compras-precios]', error.message);
    return { disponible: false, precios: [] };
  }
  return {
    disponible: true,
    precios: ((data ?? []) as Fila[]).map((r) => ({
      productId: Number(r.product_id),
      rol: r.rol === 'respaldo' ? 'respaldo' : 'principal',
      proveedor: r.proveedor ?? '',
      precio: Number(r.precio),
      moneda: r.moneda === 'USD' ? 'USD' : 'ARS',
      motivo: r.motivo ?? '',
      actualizadoPor: r.actualizado_por,
      actualizadoEn: r.updated_at,
    })),
  };
}

export async function guardarPrecioEditado(x: Omit<PrecioEditado, 'actualizadoPor' | 'actualizadoEn'> & { nombre: string }, usuario: string): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('plan_compras_precios').upsert(
    { product_id: x.productId, rol: x.rol, nombre: x.nombre, proveedor: x.proveedor, precio: x.precio, moneda: x.moneda, motivo: x.motivo, actualizado_por: usuario, updated_at: new Date().toISOString() },
    { onConflict: 'product_id,rol' },
  );
  if (error) throw new Error(error.message);
}

export async function borrarPrecioEditado(productId: number, rol: RolPrecio): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('plan_compras_precios').delete().eq('product_id', productId).eq('rol', rol);
  if (error) throw new Error(error.message);
}
