import { searchReadAll, searchReadPorLotes } from './client';
import { conCachePersistente } from '@/lib/cache-persistente';
import { getArgentinaTodayIso } from './oee';
import { familiasDeCategorias } from './logistica-rotacion-politica';
import { BLOCK_ESPUMA_CATEG_ID } from './logistica-demora-remito';
import { getPedidoRemitoAnio } from './logistica-pedido-remito';
import { calcularLimites, diasEntre, pedidosDeOrigen, type LimitesPlazo, type OrdenPlazo } from '@/lib/produccion-plazo';

/**
 * Órdenes de producción terminadas en el mes y fabricadas para un pedido de venta, con los días desde el pedido
 * (`sale.order.date_order`) hasta el fin de fabricación (`date_finished`). Las órdenes de stock (sin pedido) no tienen
 * fecha desde la cual medir y quedan afuera. Solo lectura.
 */
const CHUNK = 500;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

const fechaArgentina = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - 3 * 3_600_000).toISOString().slice(0, 10);

async function calcularMes(mes: string): Promise<OrdenPlazo[]> {
  const [y, m] = mes.split('-').map(Number) as [number, number];
  const siguiente = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const mos = await searchReadAll<{ id: number; name: string; product_id: [number, string]; date_finished: string; qty_produced: number; product_qty: number; origin: string | false }>({
    model: 'mrp.production',
    domain: [['state', '=', 'done'], ['date_finished', '>=', `${mes}-01 03:00:00`], ['date_finished', '<', `${siguiente} 03:00:00`], ['origin', 'ilike', 'S']],
    fields: ['name', 'product_id', 'date_finished', 'qty_produced', 'product_qty', 'origin'],
  });
  const conPedido = mos.filter((o) => pedidosDeOrigen(o.origin).length > 0);
  if (!conPedido.length) return [];

  const ordenes = await searchReadPorLotes<{ id: number; name: string; date_order: string }>({ model: 'sale.order', fields: ['name', 'date_order'] }, 'name', [...new Set(conPedido.flatMap((o) => pedidosDeOrigen(o.origin)))], CHUNK);
  const fechaPedido = new Map(ordenes.map((o) => [o.name, fechaArgentina(o.date_order)]));
  const prods = await searchReadPorLotes<{ id: number; display_name: string; categ_id: [number, string] | false }>(
    { model: 'product.product', fields: ['display_name', 'categ_id'], context: { active_test: false } },
    'id',
    [...new Set(conPedido.map((o) => o.product_id[0]))],
    CHUNK
  );
  const categIds = [...new Set(prods.flatMap((p) => (p.categ_id ? [p.categ_id[0]] : [])))];
  const familias = await familiasDeCategorias(categIds);
  const cats = categIds.length ? await searchReadAll<{ id: number; parent_path: string }>({ model: 'product.category', domain: [['id', 'in', categIds]], fields: ['parent_path'] }) : [];
  const block = new Set(cats.filter((c) => String(c.parent_path ?? '').split('/').includes(String(BLOCK_ESPUMA_CATEG_ID))).map((c) => c.id));
  const meta = new Map(prods.map((p) => [p.id, p]));

  const out: OrdenPlazo[] = [];
  for (const o of conPedido) {
    const p = meta.get(o.product_id[0]);
    if (!p?.categ_id || block.has(p.categ_id[0])) continue;
    const familia = familias.get(p.categ_id[0]);
    if (familia !== 'sillones' && familia !== 'colchones') continue;
    // Con varios pedidos en el origen manda el más antiguo.
    const pedido = pedidosDeOrigen(o.origin)
      .filter((n) => fechaPedido.has(n))
      .sort((a, b) => fechaPedido.get(a)!.localeCompare(fechaPedido.get(b)!))[0];
    const cant = o.qty_produced > 0 ? o.qty_produced : o.product_qty;
    if (!pedido || !(cant > 0)) continue;
    const cierre = fechaArgentina(o.date_finished);
    out.push({ mo: o.name, pedido, producto: p.display_name, familia, fechaPedido: fechaPedido.get(pedido)!, cierre, dias: diasEntre(fechaPedido.get(pedido)!, cierre), cant });
  }
  return out;
}

export function getProduccionPlazoMes(mes: string): Promise<OrdenPlazo[]> {
  if (mes > getArgentinaTodayIso().slice(0, 7)) return Promise.resolve([]);
  return conCachePersistente('prodplazo1', mes, mes < getArgentinaTodayIso().slice(0, 7) ? TTL_CERRADO_MS : TTL_ABIERTO_MS, () => calcularMes(mes));
}

/** Límite de días de cada mes: el promedio ponderado de pedido a remito de Producción > Entrega producción + el margen de la familia. */
export async function getLimitesPlazo(meses: string[]): Promise<LimitesPlazo> {
  const anios = [...new Set(meses.map((m) => Number(m.slice(0, 4))))];
  const entregas = (await Promise.all(anios.map(getPedidoRemitoAnio))).flatMap((a) => a.meses);
  const limites = calcularLimites(meses, entregas);
  // A principio de enero puede no haber remitos todavía: se usa el último mes del año anterior.
  if (!Object.values(limites).some((l) => !l.sillones || !l.colchones)) return limites;
  const previo = await getPedidoRemitoAnio(Math.min(...anios) - 1);
  return calcularLimites(meses, [...previo.meses, ...entregas]);
}
