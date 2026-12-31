import { getVentasGerencia } from '@/lib/odoo/ventas-gerencia';
import { fmtNum, objetivoProrrateado, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Cumplimiento del plan de venta (%): el «Total equivalente» de Gerencia General > Ventas, la pestaña a la que lleva la tarjeta.
 * Objetivo = fila «Plan de venta equivalente Unidades» de la planilla de Odoo (prorrateado a días hábiles si el mes está en
 * curso); real = las unidades vendidas convertidas con la misma fórmula.
 */
export const planVenta: Resolver = async ({ mes }) => {
  const data = await getVentasGerencia(Number(mes.slice(0, 4)));
  const i = Number(mes.slice(5, 7)) - 1;
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const real = data.equivalente.real[i] ?? 0;
  const obj = objetivoProrrateado(data.equivalente.objetivo[i] ?? 0, data.diasTranscurridos[i] ?? 0, data.diasTotal[i] ?? 0);
  const r = razon(real, obj);
  if (r === null) return { valor: null, detalle: 'No hay plan de venta cargado para el mes en el tablero de gestión de Odoo' };
  return {
    valor: r * 100,
    detalle: `${fmtNum(real, 1)} sillones equivalentes vendidos ÷ objetivo ${fmtNum(obj, 1)} a la fecha. Total equivalente según la fórmula de la planilla de Odoo, el mismo de Gerencia General > Ventas.`,
  };
};
