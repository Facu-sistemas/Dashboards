import { getNumerosFinanzas } from '@/lib/odoo/finanzas-numeros';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/** Costo financiero como % de las ventas del mes, el mismo número de Finanzas > Costos financieros (1. Costo financiero). */
export const costoFinanciero: Resolver = async ({ mes }) => {
  const data = await getNumerosFinanzas(Number(mes.slice(0, 4)));
  const m = data.meses.find((x) => x.mes === mes);
  if (!m || m.futuro || m.pctCosto === null) return { valor: null, detalle: 'No hay ventas del mes para calcular el costo financiero' };
  return { valor: m.pctCosto, detalle: `Costo financiero $${fmtNum(m.costo.total)} ÷ ventas $${fmtNum(m.ventas)}` };
};
