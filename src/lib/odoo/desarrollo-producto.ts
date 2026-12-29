import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import type { Fabricado } from '@/lib/desarrollo-producto';

/**
 * Unidades fabricadas por producto y día en un año (órdenes de fabricación terminadas): las mismas capas de valoración que usa
 * Comercial > Costos. Solo lectura. Odoo guarda la hora en UTC; el día se pasa a hora de Argentina (UTC-3).
 */
export async function getFabricadoPorDia(productos: number[], anio: number): Promise<Fabricado[]> {
  const ids = [...new Set(productos)].sort((a, b) => a - b);
  if (!ids.length) return [];
  return withTtlCache(`desarrollo-fabricado:${anio}:${ids.join()}`, 5 * 60_000, async () => {
    const [variantes, capas] = await Promise.all([
      searchReadAll<{ id: number; product_tmpl_id: [number, string] }>({
        model: 'product.product',
        domain: [['product_tmpl_id', 'in', ids], ['active', 'in', [true, false]]],
        fields: ['product_tmpl_id'],
      }),
      searchReadAll<{ id: number; product_id: [number, string]; quantity: number; create_date: string }>({
        model: 'stock.valuation.layer',
        domain: [
          ['quantity', '>', 0],
          ['stock_move_id.production_id', '!=', false],
          ['product_id.product_tmpl_id', 'in', ids],
          ['create_date', '>=', `${anio}-01-01 03:00:00`],
          ['create_date', '<', `${anio + 1}-01-01 03:00:00`],
        ],
        fields: ['product_id', 'quantity', 'create_date'],
      }),
    ]);
    const plantilla = new Map(variantes.map((v) => [v.id, v.product_tmpl_id[0]]));
    const acc = new Map<string, Fabricado>();
    for (const c of capas) {
      const producto = plantilla.get(c.product_id[0]);
      if (producto === undefined) continue;
      const fecha = new Date(Date.parse(`${c.create_date.replace(' ', 'T')}Z`) - 3 * 3_600_000).toISOString().slice(0, 10);
      const k = `${producto}|${fecha}`;
      const f = acc.get(k) ?? { producto, fecha, cantidad: 0 };
      f.cantidad += c.quantity;
      acc.set(k, f);
    }
    return [...acc.values()];
  });
}
