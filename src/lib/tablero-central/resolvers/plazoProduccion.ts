import { getProduccionPlazoMes } from '@/lib/odoo/produccion-plazo';
import { MAXIMO_DIAS, resumir } from '@/lib/produccion-plazo';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/** Unidades fabricadas en el mes fuera del plazo desde el pedido. El mismo número que las tarjetas de Cumplimiento de entrega. */
export const plazoProduccion: Resolver = async ({ mes }) => {
  const ordenes = await getProduccionPlazoMes(mes);
  if (!ordenes.length) return { valor: null, detalle: 'Sin órdenes de producción contra pedido terminadas en el mes' };
  const r = resumir(ordenes);
  const texto = `Sillones ${fmtNum(r.sillones.fuera)} · Colchones ${fmtNum(r.colchones.fuera)}`;
  return {
    valor: r.sillones.fuera + r.colchones.fuera,
    secundario: { etiqueta: 'Por categoría', texto },
    detalle: `${texto}. Máximo desde el pedido hasta el fin de fabricación: sillones ${MAXIMO_DIAS.sillones} días, colchones ${MAXIMO_DIAS.colchones}.`,
  };
};
