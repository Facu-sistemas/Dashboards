import { DIAS_ROTACION_LENTA, TASA_FINANCIERA_ANUAL, getRotacionMes } from '@/lib/odoo/logistica-rotacion';
import { fmtNum, fmtPesos } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Stock con 90+ días de rotación ($M): valor a costo del producto final (colchones, bases, sillones y reventa) cuya cobertura es de 90 días o
 * más —o que no se vendió en los últimos 90 días—, al fin del mes (al día de hoy en el mes en curso). Es el capital inmovilizado; lo
 * que cuesta tenerlo parado (tasa financiera anual de la planilla de rentabilidad ÷ 12) va en el detalle. El ranking de productos
 * está en Logística > Rotación de stock.
 */
export const stockRotacion: Resolver = async ({ mes }) => {
  const r = await getRotacionMes(mes);
  if (r.futuro) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  if (!r.productos.length) return { valor: null, detalle: 'No hay stock valorizado de producto final al corte del mes' };
  return {
    valor: r.valorLento / 1_000_000,
    detalle:
      `${r.productosLentos} productos con ${DIAS_ROTACION_LENTA}+ días de rotación o sin ventas en 90 días: ${fmtPesos(r.valorLento)} a costo ` +
      `(${r.pctLento === null ? '—' : fmtNum(r.pctLento, 1)}% de los ${fmtPesos(r.valorTotal)} de stock de producto final; ${fmtPesos(r.valorSinMovimiento)} sin movimiento). ` +
      `Costo financiero de tenerlo parado ≈ ${fmtPesos(r.costoFinancieroMensual)} por mes (${fmtNum(TASA_FINANCIERA_ANUAL * 100)}% anual). Corte: ${r.corte.split('-').reverse().join('/')}.`,
  };
};
