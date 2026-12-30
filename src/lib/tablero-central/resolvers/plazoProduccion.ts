import { getLimitesPlazo, getProduccionPlazoMes } from '@/lib/odoo/produccion-plazo';
import { MARGEN_DIAS, resumir, type FamiliaPlazo } from '@/lib/produccion-plazo';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

const dias = (n: number) => n.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Unidades fabricadas en el mes por encima del límite flexible. El mismo número que la tarjeta de Entrega producción. */
const porFamilia = (familia: FamiliaPlazo): Resolver => async ({ mes }) => {
  const [ordenes, limites] = await Promise.all([getProduccionPlazoMes(mes), getLimitesPlazo([mes])]);
  const { fuera, total } = resumir(ordenes, limites)[familia];
  const l = limites[mes]?.[familia];
  if (!l) return { valor: null, detalle: `Sin remitos de ${familia} para calcular el promedio de pedido a remito` };
  if (!total) return { valor: null, detalle: `Sin órdenes de ${familia} contra pedido terminadas en el mes` };
  const de = l.mesPromedio === mes ? 'del mes' : `de ${l.mesPromedio.slice(5)}/${l.mesPromedio.slice(0, 4)}, porque este mes todavía no tiene remitos`;
  return {
    valor: fuera,
    detalle: `${fmtNum(fuera)} de ${fmtNum(total)} unidades fabricadas para pedido. Límite: promedio de pedido a remito ${de} (${dias(l.promedio)} días) + ${MARGEN_DIAS[familia]} = ${dias(l.dias)} días.`,
  };
};

export const plazoProduccionSillones = porFamilia('sillones');
export const plazoProduccionColchones = porFamilia('colchones');
