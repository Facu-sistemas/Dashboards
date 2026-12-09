import { getVentasGerencia } from '@/lib/odoo/ventas-gerencia';
import { fmtNum, objetivoProrrateado, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Reventa vs objetivo (%), la misma cuenta de Gerencia General > Ventas (tarjeta "Reventa $"): reventa en $ de los pedidos confirmados
 * (con todos los subrubros) ÷ objetivo consensuado de reventa del tablero de gestión de Odoo, prorrateado a los días hábiles
 * transcurridos si el mes está en curso.
 */
export const reventaObjetivo: Resolver = async ({ mes }) => {
  const data = await getVentasGerencia(Number(mes.slice(0, 4)));
  const i = Number(mes.slice(5, 7)) - 1;
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const real = data.real.reventa[i] ?? 0;
  const obj = objetivoProrrateado(data.objetivo.reventa[i] ?? 0, data.diasTranscurridos[i] ?? 0, data.diasTotal[i] ?? 0);
  const r = razon(real, obj);
  if (r === null) return { valor: null, detalle: 'No hay objetivo de reventa cargado para el mes en el tablero de gestión de Odoo' };
  return { valor: r * 100, detalle: `Reventa vendida $${fmtNum(real)} ÷ objetivo $${fmtNum(obj)} (consensuado del mes a la fecha, por días hábiles). Pedidos confirmados con todos los subrubros.` };
};
