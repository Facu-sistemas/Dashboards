import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { getPlanComprasMp } from '@/lib/odoo/plan-compras-mp';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Capital inmovilizado de materia prima y reventa en $M: la misma suma que Compras > Inventario inmovilizado, que sale del Plan de ventas y
 * compras MP (Σ de lo que sobra en cada insumo: todo el stock si no se mueve hace 3+ meses, no tiene consumo o está discontinuado, y el
 * stock que supera el punto de pedido + 1 mes de consumo).
 * Es una foto de hoy (stock y OC de Odoo en vivo): solo responde para el mes en curso; los meses cerrados leen la foto guardada
 * y los que no tienen foto quedan sin dato (si no, el gráfico repetiría el valor de hoy en toda la historia).
 */
export const inventarioInmovilizado: Resolver = async ({ mes }) => {
  if (mes !== getArgentinaTodayIso().slice(0, 7)) return { valor: null, detalle: 'Es una foto del stock de hoy: los meses anteriores solo tienen dato si se guardó su foto' };
  const { filas } = await getPlanComprasMp();
  const inm = filas.reduce((a, f) => a + Math.max(0, f.sobraPesos || 0), 0);
  const tot = filas.reduce((a, f) => a + Math.max(0, f.stockPesos || 0), 0);
  const pct = tot > 0 ? (inm / tot) * 100 : 0;
  return {
    valor: inm / 1e6,
    detalle: `Inmovilizado $${fmtNum(inm)} de $${fmtNum(tot)} de stock de materia prima y reventa (${pct.toFixed(1)}%)`,
  };
};
