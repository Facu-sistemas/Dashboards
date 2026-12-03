import { getVentasGerencia } from '@/lib/odoo/ventas-gerencia';
import { EQ_COL } from '@/components/gerencia/equivalencias';
import { fmtNum, objetivoProrrateado, razon, totalEquivalente } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Cumplimiento del plan de venta (%): unidades equivalentes vendidas (sillones UE + colchones ÷ 3) sobre el objetivo
 * consensuado de Gerencia (mismo equivalente), prorrateado a los días hábiles transcurridos si el mes está en curso.
 * Sin block (el catálogo habla de colchones y sillones).
 */
export const planVenta: Resolver = async ({ mes }) => {
  const data = await getVentasGerencia(Number(mes.slice(0, 4)));
  const i = Number(mes.slice(5, 7)) - 1;
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const real = totalEquivalente(data.real.sillonesUE[i] ?? 0, data.real.colchonesCant[i] ?? 0, EQ_COL);
  const objMes = totalEquivalente(data.objetivo.sillones[i] ?? 0, data.objetivo.colchones[i] ?? 0, EQ_COL);
  const obj = objetivoProrrateado(objMes, data.diasTranscurridos[i] ?? 0, data.diasTotal[i] ?? 0);
  const r = razon(real, obj);
  if (r === null) return { valor: null, detalle: 'No hay plan de venta cargado para el mes en el tablero de gestión de Odoo' };
  return {
    valor: r * 100,
    detalle: `${fmtNum(real, 1)} u. equivalentes vendidas ÷ plan ${fmtNum(obj, 1)} (${fmtNum(data.objetivo.sillones[i] ?? 0)} sillones + ${fmtNum(data.objetivo.colchones[i] ?? 0)} colchones ÷ ${EQ_COL}, a la fecha)`,
  };
};
