import { getDemoraMes, resumirDemora } from '@/lib/odoo/logistica-demora-remito';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Demora de producción a remito (días): promedio de todas las órdenes de producción terminadas que salieron en un remito a cliente en el
 * mes, desde el cierre de la orden hasta el último remito. Es el mismo número de Logística > Cumplimiento de entrega (sin filtros).
 */
export const demoraProduccionRemito: Resolver = async ({ mes }) => {
  const d = await getDemoraMes(mes);
  const r = resumirDemora(d.productos);
  if (r.promedio === null || r.desvio === null) return { valor: null, detalle: 'Ninguna orden de producción del mes salió en un remito (o el mes todavía no empezó)' };
  return {
    valor: r.promedio,
    secundario: {
      etiqueta: 'Desvío estándar',
      texto: `${fmtNum(r.desvio, 1)} días`,
      ayuda: 'Cuánto se dispersan las demoras alrededor del promedio, en días. Cuanto más alto, más impredecible es cuánto tarda cada producto en salir.',
    },
    detalle: `${fmtNum(r.ordenes)} órdenes de producción de ${fmtNum(d.productos.length)} productos, ${fmtNum(r.promedio, 1)} días de promedio entre el cierre de la orden y el último remito. Se pudieron unir ${fmtNum(d.renglonesUnidos)} de ${fmtNum(d.renglones)} renglones de remito con su orden; el resto (reventa o fabricado para stock) no tiene demora medible.`,
  };
};
