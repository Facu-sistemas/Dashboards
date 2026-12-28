import { getProduccionPlazoMes } from '@/lib/odoo/produccion-plazo';
import { MAXIMO_DIAS, resumir, type FamiliaPlazo } from '@/lib/produccion-plazo';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/** Unidades fabricadas en el mes fuera del plazo desde el pedido. El mismo número que la tarjeta de Entrega producción. */
const porFamilia = (familia: FamiliaPlazo): Resolver => async ({ mes }) => {
  const { fuera, total } = resumir(await getProduccionPlazoMes(mes))[familia];
  if (!total) return { valor: null, detalle: `Sin órdenes de ${familia} contra pedido terminadas en el mes` };
  return {
    valor: fuera,
    detalle: `${fmtNum(fuera)} de ${fmtNum(total)} unidades fabricadas para pedido. Máximo desde el pedido hasta el fin de fabricación: ${MAXIMO_DIAS[familia]} días.`,
  };
};

export const plazoProduccionSillones = porFamilia('sillones');
export const plazoProduccionColchones = porFamilia('colchones');
