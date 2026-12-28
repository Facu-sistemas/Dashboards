// Reglas de reabastecimiento (stock.warehouse.orderpoint) de los insumos, tal como están hoy en Odoo. Solo lectura.
// Lo que escribe en estas reglas está aparte, en reabastecimiento-write.ts.
import { searchReadPorLotes } from './client';
import type { ReglaOdoo } from '@/lib/plan-compras-mp-tipos';

type Orderpoint = {
  id: number;
  product_id: [number, string];
  location_id: [number, string] | false;
  product_min_qty: number;
  product_max_qty: number;
  qty_multiple: number;
  trigger: string;
  active: boolean;
  write_uid: [number, string] | false;
  write_date: string;
};

/** Una regla por producto (en Odoo hay una sola por producto; si hubiera más, gana la de id más bajo). */
export async function leerReglasOdoo(productIds: number[]): Promise<Map<number, ReglaOdoo>> {
  const filas = productIds.length
    ? await searchReadPorLotes<Orderpoint>(
        {
          model: 'stock.warehouse.orderpoint',
          domain: [['active', '=', true]],
          fields: ['product_id', 'location_id', 'product_min_qty', 'product_max_qty', 'qty_multiple', 'trigger', 'active', 'write_uid', 'write_date'],
          order: 'id asc',
        },
        'product_id',
        productIds,
      )
    : [];
  const map = new Map<number, ReglaOdoo>();
  for (const o of filas) {
    if (map.has(o.product_id[0])) continue;
    map.set(o.product_id[0], {
      id: o.id,
      ubicacion: o.location_id ? o.location_id[1] : '',
      min: o.product_min_qty,
      max: o.product_max_qty,
      multiplo: o.qty_multiple,
      trigger: o.trigger === 'auto' ? 'Automático' : 'Manual',
      modificadoPor: o.write_uid ? o.write_uid[1] : '',
      modificadoEn: o.write_date ?? '',
    });
  }
  return map;
}
