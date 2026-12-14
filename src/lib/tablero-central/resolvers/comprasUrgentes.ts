import { getComprasUrgentes } from '@/lib/odoo/compras-urgentes';
import { addDaysIso, monthBounds } from '@/lib/date';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Compras urgentes del mes: cantidad de órdenes de compra marcadas con Urgencia = Sí y su importe total por moneda, la misma
 * consulta y la misma suma (amount_total) que Compras > Compras urgentes.
 */
export const comprasUrgentes: Resolver = async ({ mes }) => {
  const { start, endExclusive } = monthBounds(mes);
  const { ordenes } = await getComprasUrgentes(start, addDaysIso(endExclusive, -1));
  const porMoneda = new Map<string, number>();
  for (const o of ordenes) porMoneda.set(o.moneda, (porMoneda.get(o.moneda) ?? 0) + o.total);
  const importe = [...porMoneda].map(([moneda, total]) => `${moneda} ${fmtNum(total)}`).join(' · ') || '0';
  return {
    valor: ordenes.length,
    secundario: { etiqueta: 'Importe', texto: importe, ayuda: 'Suma del total con impuestos (amount_total) de las órdenes urgentes del mes, separada por moneda.' },
    detalle: `${ordenes.length} órdenes de compra con Urgencia = Sí en el mes · importe ${importe}`,
  };
};
