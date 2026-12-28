import { searchReadAll, searchReadPorLotes } from './client';
import { SIN_PLANIFICAR, type LineaVenta } from '@/lib/telas-corte';

type Linea = {
  id: number;
  order_id: [number, string];
  order_partner_id: [number, string] | false;
  name: string;
  product_id: [number, string];
  product_uom_qty: number;
  qty_delivered: number;
  state: string;
  create_date: string;
};

/**
 * Líneas de venta de sillones que entraron en los últimos `dias` días y siguen en cotización o confirmadas (las canceladas no entran).
 * Solo lectura. Se trae toda la categoría «Sillon» y el cruce con la lista de cortes se hace del lado del servidor de la web
 * (la descripción de la línea no se puede comparar por prefijo con tantos nombres desde Odoo).
 */
type Mo = { id: number; name: string; origin: string; product_id: [number, string]; planning_date: string | false; state: string };

export async function getLineasSillones(dias: number): Promise<LineaVenta[]> {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  const rows = await searchReadAll<Linea>({
    model: 'sale.order.line',
    domain: [
      ['state', 'in', ['draft', 'sale']],
      ['create_date', '>=', desde],
      ['product_id.categ_id.complete_name', 'ilike', 'Sillon'],
    ],
    fields: ['order_id', 'order_partner_id', 'name', 'product_id', 'product_uom_qty', 'qty_delivered', 'state', 'create_date'],
    order: 'create_date desc',
    limit: 20000,
  });
  // Órdenes de fabricación de esos pedidos: Odoo guarda el número de pedido en `origin`. Se vincula por pedido + producto.
  const pedidos = [...new Set(rows.map((r) => r.order_id[1]))];
  const mos = await searchReadPorLotes<Mo>(
    { model: 'mrp.production', domain: [['state', '!=', 'cancel']], fields: ['name', 'origin', 'product_id', 'planning_date', 'state'], limit: 20000 },
    'origin',
    pedidos
  );
  const porClave = new Map<string, Mo[]>();
  for (const m of mos) porClave.set(`${m.origin}|${m.product_id[0]}`, [...(porClave.get(`${m.origin}|${m.product_id[0]}`) ?? []), m]);

  return rows.map((r) => {
    const ms = porClave.get(`${r.order_id[1]}|${r.product_id[0]}`) ?? [];
    const fechas = ms.map((m) => (m.planning_date ? m.planning_date.slice(0, 10) : SIN_PLANIFICAR));
    const reales = fechas.filter((f) => f !== SIN_PLANIFICAR).sort();
    return {
      id: r.id,
      orden: r.order_id[1],
      cliente: r.order_partner_id ? r.order_partner_id[1] : '',
      descripcion: r.name,
      producto: r.product_id[1],
      pedido: r.product_uom_qty,
      entregado: r.qty_delivered,
      estado: r.state === 'sale' ? ('sale' as const) : ('draft' as const),
      creada: r.create_date,
      // si hay una orden con fecha real, esa manda; si todas están en 2100, queda sin planificar
      planificada: ms.length ? (reales[0] ?? SIN_PLANIFICAR) : null,
      sinPlanificar: ms.length > 0 && reales.length === 0,
      ordenes: ms.map((m) => m.name),
    };
  });
}
