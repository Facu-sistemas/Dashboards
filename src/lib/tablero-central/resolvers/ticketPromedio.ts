import { getFacturacionGerencia } from '@/lib/odoo/facturacion-gerencia';
import { EQ_BLO, EQ_COL } from '@/components/gerencia/equivalencias';
import { fmtNum, fmtPesos, razon, totalEquivalente } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Ticket promedio ($): facturación neta del mes / total equivalente facturado (sillones UE + colchones ÷ 3 + block ÷ 55),
 * con los mismos números y factores que Gerencia General > Facturación.
 */
export const ticketPromedio: Resolver = async ({ mes }) => {
  const data = await getFacturacionGerencia(Number(mes.slice(0, 4)));
  const i = Number(mes.slice(5, 7)) - 1;
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const pesos = data.real.totalPesos[i] ?? 0;
  const eq = totalEquivalente(data.real.sillonesUE[i] ?? 0, data.real.colchonesCant[i] ?? 0, EQ_COL, data.real.block[i] ?? 0, EQ_BLO);
  const valor = razon(pesos, eq);
  if (valor === null) return { valor: null, detalle: 'No hay unidades equivalentes facturadas en el mes' };
  return { valor, detalle: `Facturado ${fmtPesos(pesos)} (sin IVA, neto de N/C) ÷ ${fmtNum(eq, 1)} u. equivalentes` };
};
