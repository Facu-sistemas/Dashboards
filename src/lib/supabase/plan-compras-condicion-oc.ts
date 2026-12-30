// Condición de pago «sobre la OC» por proveedor (importadores que pagan un % al emitir la OC y el resto cuando sale del puerto).
// Se carga en la web (Presupuesto de compras + / −). Tabla: docs/plan-compras-condicion-oc.sql. Si la tabla no existe, se usa el término de Odoo.
import { getSupabaseAdminClient } from './admin';

export interface CondicionOc {
  /** Nombre del proveedor tal como lo usa el plan (clave en minúsculas en la tabla). */
  proveedor: string;
  sobreOc: boolean;
  /** % que se paga al emitir la OC (0 a 100). */
  pctOc: number;
  /** El resto se paga estos días antes de la llegada (cuando sale del puerto). */
  diasAntesLlegada: number;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
}

type Fila = { proveedor_clave: string; proveedor: string; sobre_oc: boolean; pct_oc: number | string; dias_antes_llegada: number | string; actualizado_por: string | null; updated_at: string | null };

export const claveProveedor = (n: string) => n.trim().toLowerCase();

export async function leerCondicionesOc(): Promise<{ disponible: boolean; condiciones: CondicionOc[] }> {
  const { data, error } = await getSupabaseAdminClient().from('plan_compras_condicion_oc').select('*').limit(5000);
  if (error) {
    console.error('[plan-compras-condicion-oc]', error.message);
    return { disponible: false, condiciones: [] };
  }
  return {
    disponible: true,
    condiciones: ((data ?? []) as Fila[]).map((r) => ({
      proveedor: r.proveedor ?? r.proveedor_clave,
      sobreOc: !!r.sobre_oc,
      pctOc: Number(r.pct_oc) || 0,
      diasAntesLlegada: Number(r.dias_antes_llegada) || 0,
      actualizadoPor: r.actualizado_por,
      actualizadoEn: r.updated_at,
    })),
  };
}

export async function guardarCondicionOc(x: Omit<CondicionOc, 'actualizadoPor' | 'actualizadoEn'>, usuario: string): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('plan_compras_condicion_oc').upsert(
    { proveedor_clave: claveProveedor(x.proveedor), proveedor: x.proveedor.trim(), sobre_oc: x.sobreOc, pct_oc: x.pctOc, dias_antes_llegada: x.diasAntesLlegada, actualizado_por: usuario, updated_at: new Date().toISOString() },
    { onConflict: 'proveedor_clave' },
  );
  if (error) throw new Error(error.message);
}

export async function borrarCondicionOc(proveedor: string): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('plan_compras_condicion_oc').delete().eq('proveedor_clave', claveProveedor(proveedor));
  if (error) throw new Error(error.message);
}
