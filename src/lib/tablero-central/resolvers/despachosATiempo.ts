import { getCumplimientoData } from '@/lib/odoo/cumplimiento-despachos';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/** % de despachos a tiempo, el mismo número de Logística > Cumplimiento de entrega (remito despachado el día programado o antes, sin devoluciones). */
export const despachosATiempo: Resolver = async ({ mes }) => {
  const data = await getCumplimientoData();
  const m = data.meses.find((x) => x.month === mes);
  if (!m) return { valor: null, detalle: 'Logística > Cumplimiento de entrega solo cubre los últimos 6 meses' };
  if (m.pctATiempo == null) return { valor: null, detalle: 'No hubo despachos en el mes' };
  return { valor: m.pctATiempo, detalle: `${fmtNum(m.aTiempo)} de ${fmtNum(m.total)} remitos de salida despachados el día programado o antes` };
};
