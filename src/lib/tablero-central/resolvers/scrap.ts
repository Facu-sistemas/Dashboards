import { leerScrap } from '@/lib/scrap-datos';
import { maderaTotales, poliesterTotales, rangoDe } from '@/lib/scrap-calc';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Scrap (PRO-01) del mes, en kg: desperdicio de madera (listones y placas) y de poliéster, el mismo total que muestra
 * Producción > Scrap. Sale de las hojas de Google de Producción. Tela, espuma, cáscara y nylon todavía no tienen hoja,
 * así que el valor no los incluye. Un mes sin pesadas de madera ni fila de poliéster es "Sin dato".
 */
export const scrap: Resolver = async ({ mes }) => {
  const { madera, consumoMadera, poliester } = await leerScrap();
  const anio = Number(mes.slice(0, 4));
  const rango = rangoDe({ anio, periodo: `M${Number(mes.slice(5, 7)) - 1}`, del: '', al: '' }, `${anio}-12-31`);
  const m = maderaTotales(madera, consumoMadera, rango);
  const p = poliesterTotales(poliester, rango);
  const hayMadera = madera.dias.some((d) => d.fecha >= rango.del && d.fecha <= rango.al);
  if (!hayMadera && p.meses.length === 0) return { valor: null, detalle: 'Las hojas de madera y poliéster no tienen datos de ese mes' };
  return {
    valor: Math.round(m.kg + p.desperdicioTotalKg),
    detalle: `Madera ${fmtNum(m.kg)} kg (listones ${fmtNum(m.listonesKg)}, placas ${fmtNum(m.placasKg)}) + poliéster ${fmtNum(p.desperdicioTotalKg)} kg, de las hojas de Google de Producción. No incluye tela, espuma, cáscara ni nylon (todavía sin hoja)`,
  };
};
