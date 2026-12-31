import { cumplimientoCompras } from '@/lib/odoo/compras-resumen';
import type { Resolver } from './tipos';

/**
 * Cumplimiento del presupuesto de compras (%) = comprado ÷ presupuesto del mes × 100. Es la misma cuenta que Compras > Cumplimiento
 * presupuesto: hasta dic 2026 por mes de llegada (libro); desde ene 2027, lo que se paga en el mes según la condición del proveedor
 * (presupuesto = «Presupuesto ($)» sin IVA; comprado = remitos llevados al mes en que se pagan). Solo lectura.
 */
export const presupuestoCompras: Resolver = async ({ mes }) => {
  const c = await cumplimientoCompras(mes);
  if (!c) return { valor: null, detalle: 'El presupuesto de compras arranca en octubre 2026.' };
  const { presupuesto, real, pct } = c.totales;
  if (pct == null) return { valor: null, detalle: 'No hay un presupuesto de compras fijado para ese mes.' };
  const M = (n: number) => `$${(n / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;
  return {
    valor: pct,
    detalle: `Recibido ${M(real)} / presupuesto ${M(presupuesto)}. ${c.origen === 'libro' ? 'Solo materia prima (presupuesto aprobado en noviembre 2026).' : 'Materia prima y reventa (Plan de compras fijado antes de empezar el mes).'}`,
    secundario: { etiqueta: 'Comprado', texto: `${M(real)} de ${M(presupuesto)}`, ayuda: 'Recibido de proveedores en el mes (remitos de Odoo menos devoluciones), al precio del presupuesto. Detalle por categoría en Compras > Cumplimiento presupuesto.' },
  };
};
