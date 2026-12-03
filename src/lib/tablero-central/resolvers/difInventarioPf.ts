import { readGroup, searchReadAll } from '@/lib/odoo/client';
import { getAjustesInventario } from '@/lib/odoo/ajustes-inventario';
import { COLCHONES_CATEG_IDS, LIVING_CATEG_IDS } from '@/lib/odoo/oee';
import { monthBounds } from '@/lib/date';
import { difAbsolutaPorCategoria, fmtPesos, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

/** Mismo corte que los ajustes de inventario: capas con valor absurdo (corruptas) que rompen cualquier suma. */
const MAX_VALUE = 1e12;
const PF_CATEG_IDS = [...COLCHONES_CATEG_IDS, ...LIVING_CATEG_IDS];

/**
 * Diferencia de inventario de producto final (%): ajustes de inventario del mes en categorías de Colchones y Sillones
 * (Ajustes de inventario, capas de valoración con is_inventory), sumando |neto $| por categoría, sobre el stock
 * valorizado de esas mismas categorías a fin de mes (suma de las capas de valoración hasta esa fecha).
 */
export const difInventarioPf: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const { endExclusive } = monthBounds(mes);
  const cats = await searchReadAll<{ id: number; complete_name: string }>({
    model: 'product.category',
    domain: [['id', 'child_of', PF_CATEG_IDS]],
    fields: ['complete_name'],
  });
  const nombres = cats.map((c) => c.complete_name);

  const [ajustes, capas] = await Promise.all([
    getAjustesInventario(year, { categorias: nombres }),
    readGroup({
      model: 'stock.valuation.layer',
      domain: [
        ['product_id.categ_id', 'child_of', PF_CATEG_IDS],
        ['create_date', '<', `${endExclusive} 00:00:00`],
        ['value', '<', MAX_VALUE],
        ['value', '>', -MAX_VALUE],
      ],
      fields: ['value'],
      groupBy: ['company_id'],
      lazy: false,
    }),
  ]);

  const i = Number(mes.slice(5, 7)) - 1;
  const stock = capas.reduce((s, g) => s + (Number(g.value) || 0), 0);
  const dif = difAbsolutaPorCategoria(ajustes.categorias.map((c) => c.netoValor[i] ?? 0));
  const r = razon(dif, stock);
  if (r === null) return { valor: null, detalle: 'No hay stock valorizado de producto final para calcular el porcentaje' };
  return {
    valor: r * 100,
    detalle: `Diferencia de ajustes ${fmtPesos(dif)} (|neto| por categoría de colchones y sillones) ÷ stock valorizado ${fmtPesos(stock)} a fin de mes`,
  };
};
