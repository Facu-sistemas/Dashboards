import { getInventarioInmovilizado } from '@/lib/odoo/inventario-inmovilizado';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Stock inmovilizado de materia prima y reventa en $M: la misma suma que Compras > Inventario inmovilizado (Σ del inmovilizado de cada insumo:
 * todo el stock si no se mueve hace 3+ meses o está discontinuado, y el exceso sobre punto de pedido + 1 mes de consumo).
 * Es una foto de hoy (stock y OC de Odoo en vivo): solo tiene sentido para el mes en curso; los meses cerrados leen la foto guardada.
 */
export const inventarioInmovilizado: Resolver = async () => {
  const { rows } = await getInventarioInmovilizado();
  const inm = rows.reduce((a, r) => a + (r.im || 0), 0);
  const tot = rows.reduce((a, r) => a + Math.max(0, r.v || 0), 0);
  const pct = tot > 0 ? (inm / tot) * 100 : 0;
  return {
    valor: inm / 1e6,
    detalle: `Inmovilizado $${fmtNum(inm)} de $${fmtNum(tot)} de stock de materia prima y reventa (${pct.toFixed(1)}%)`,
  };
};
