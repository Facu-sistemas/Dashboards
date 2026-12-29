import { totalEqMensual } from '@/lib/equivalente-por-monto';
import { getVentasGerencia } from '@/lib/odoo/ventas-gerencia';
import { fmtNum, objetivoProrrateado, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Cumplimiento del plan de venta (%): el «Total equivalente» de Gerencia General > Ventas, la pestaña a la que lleva la tarjeta.
 * Por monto: ingreso $ de cada categoría (sillones, colchones, block y reventa) ÷ ticket objetivo de un sillón, contra el
 * consensuado en $ pasado igual, prorrateado a los días hábiles transcurridos si el mes está en curso.
 */
export const planVenta: Resolver = async ({ mes }) => {
  const data = await getVentasGerencia(Number(mes.slice(0, 4)));
  const i = Number(mes.slice(5, 7)) - 1;
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const ticket = data.objetivo.ticket.sillones;
  const real = totalEqMensual(data.real.ingresoPesos, ticket)[i] ?? 0;
  const obj = objetivoProrrateado(totalEqMensual(data.objetivo.pesos, ticket)[i] ?? 0, data.diasTranscurridos[i] ?? 0, data.diasTotal[i] ?? 0);
  const r = razon(real, obj);
  if (r === null) return { valor: null, detalle: 'No hay plan de venta cargado para el mes en el tablero de gestión de Odoo' };
  return {
    valor: r * 100,
    detalle: `${fmtNum(real, 1)} sillones equivalentes vendidos ÷ objetivo ${fmtNum(obj, 1)} a la fecha. Total equivalente por monto (ingreso $ de cada categoría ÷ ticket objetivo de sillón), el mismo de Gerencia General > Ventas.`,
  };
};
