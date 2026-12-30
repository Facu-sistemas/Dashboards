// Condición de pago «sobre la OC» por proveedor (importadores: un % al emitir la OC y el resto antes de la llegada, cuando sale del puerto).
// Se carga en la ficha del proveedor en Odoo, pestaña Ventas y compra: «Pago sobre la OC», «% al emitir la OC» y «Saldo: días antes de llegar»
// (campos creados el 30/12/2026; rollback en Respaldos Odoo). Solo lectura.
import { searchReadAll } from './client';

/** Si el % queda en 0, se toma este (lo habitual de los importadores). */
export const PCT_OC_DEFECTO = 20;
/** Si los días quedan en 0, se toman estos (cuando el barco sale del puerto). */
export const DIAS_ANTES_DEFECTO = 60;

export interface CondicionOc {
  /** Nombre del proveedor en Odoo. */
  proveedor: string;
  /** % que se paga al emitir la OC (0 a 100). */
  pctOc: number;
  /** El resto se paga estos días antes de la llegada. */
  diasAntesLlegada: number;
}

type Fila = { id: number; name: string | false; x_studio_pago_sobre_oc: boolean; x_studio_pct_al_emitir_oc: number; x_studio_dias_saldo_antes_llegada: number };

export const claveProveedor = (n: string) => n.trim().toLowerCase();

/** Valores de la ficha con los defectos aplicados (0 → 20 % y 60 días). */
export function condicionDeFila(f: Pick<Fila, 'x_studio_pct_al_emitir_oc' | 'x_studio_dias_saldo_antes_llegada'>): { pctOc: number; diasAntesLlegada: number } {
  const pct = Number(f.x_studio_pct_al_emitir_oc) || 0;
  const dias = Number(f.x_studio_dias_saldo_antes_llegada) || 0;
  return { pctOc: pct > 0 ? Math.min(100, pct) : PCT_OC_DEFECTO, diasAntesLlegada: dias > 0 ? Math.min(365, dias) : DIAS_ANTES_DEFECTO };
}

/** Proveedores con el tilde «Pago sobre la OC», por nombre en minúsculas. */
export async function leerCondicionesOc(): Promise<Map<string, CondicionOc>> {
  const filas = await searchReadAll<Fila>({
    model: 'res.partner',
    domain: [['x_studio_pago_sobre_oc', '=', true]],
    fields: ['name', 'x_studio_pago_sobre_oc', 'x_studio_pct_al_emitir_oc', 'x_studio_dias_saldo_antes_llegada'],
    context: { active_test: false },
  });
  const m = new Map<string, CondicionOc>();
  for (const f of filas) {
    if (typeof f.name !== 'string' || !f.name.trim()) continue;
    m.set(claveProveedor(f.name), { proveedor: f.name.trim(), ...condicionDeFila(f) });
  }
  return m;
}
