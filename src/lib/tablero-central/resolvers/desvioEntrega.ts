import { getCumplimientoData } from '@/lib/odoo/cumplimiento-despachos';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Desvío en el plazo de entrega (días), aproximado con Logística > Cumplimiento de entrega: demora promedio de TODOS los despachos
 * del mes contra su fecha programada (los que salieron a tiempo cuentan 0). No es "pedido → producto terminado vs plazo
 * comprometido" del V3 porque ese plazo no se carga en Odoo (commitment_date vacío). Esa pestaña cubre los últimos 6 meses.
 */
export const desvioEntrega: Resolver = async ({ mes }) => {
  const data = await getCumplimientoData();
  const m = data.meses.find((x) => x.month === mes);
  if (!m) return { valor: null, detalle: 'Logística > Cumplimiento de entrega solo cubre los últimos 6 meses' };
  if (!m.total) return { valor: null, detalle: 'No hubo despachos en el mes' };
  const tarde = m.total - m.aTiempo;
  const valor = ((m.demoraPromedioTardios ?? 0) * tarde) / m.total;
  return {
    valor,
    detalle: `${fmtNum(tarde)} de ${fmtNum(m.total)} despachos salieron tarde, ${fmtNum(m.demoraPromedioTardios ?? 0, 1)} días en promedio; repartido entre todos da ${fmtNum(valor, 1)} días. Aproximación: se mide contra la fecha programada del remito porque el plazo comprometido no se carga en Odoo.`,
  };
};
