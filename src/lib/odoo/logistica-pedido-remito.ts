import { searchReadAll, searchReadPorLotes } from './client';
import { withTtlCache } from '@/lib/cache';
import { conCachePersistente } from '@/lib/cache-persistente';
import { getArgentinaTodayIso } from './oee';
import { familiasDeCategorias } from './logistica-rotacion-politica';
import { BLOCK_ESPUMA_CATEG_ID } from './logistica-demora-remito';
import type { FilaEntrega, MesEntrega } from '@/lib/pedido-remito';

/**
 * Días corridos entre la fecha del pedido de venta (`sale.order.date_order`) y el remito de salida a cliente, por unidad y asignados
 * al mes del despacho. Solo colchones, sillones y reventa (sin PI / Block Espuma). Sin devoluciones ni movimientos sin pedido.
 * Kanban = producto sin la ruta MTO, igual que en la demora de producción. Solo lectura.
 */
const CHUNK = 800;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

const mesActual = () => getArgentinaTodayIso().slice(0, 7);
const fechaArgentina = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - 3 * 3_600_000).toISOString().slice(0, 10);

type Move = { id: number; product_id: [number, string]; quantity: number; date: string; sale_line_id: [number, string] | false };

async function calcularAnio(year: number): Promise<Map<string, MesEntrega>> {
  const movs = await searchReadAll<Move>({
    model: 'stock.move',
    domain: [
      ['state', '=', 'done'],
      ['location_dest_id.complete_name', '=', 'Partners/Customers'],
      ['picking_id.picking_type_code', '=', 'outgoing'],
      ['picking_id.origin', 'not ilike', 'Devolución'],
      ['sale_line_id', '!=', false],
      ['date', '>=', `${year}-01-01 03:00:00`],
      ['date', '<', `${year + 1}-01-01 03:00:00`],
    ],
    fields: ['product_id', 'quantity', 'date', 'sale_line_id'],
  });

  const lineas = await searchReadPorLotes<{ id: number; order_id: [number, string] }>({ model: 'sale.order.line', fields: ['order_id'] }, 'id', [...new Set(movs.map((m) => (m.sale_line_id as [number, string])[0]))], CHUNK);
  const ordenDeLinea = new Map(lineas.map((l) => [l.id, l.order_id[0]]));
  const ordenes = await searchReadPorLotes<{ id: number; date_order: string }>({ model: 'sale.order', fields: ['date_order'] }, 'id', [...new Set(ordenDeLinea.values())], CHUNK);
  const fechaPedido = new Map(ordenes.map((o) => [o.id, fechaArgentina(o.date_order)]));

  const rutas = await searchReadAll<{ id: number; name: string }>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } });
  const mto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  const prods = await searchReadPorLotes<{ id: number; display_name: string; categ_id: [number, string] | false; route_ids: number[] }>(
    { model: 'product.product', fields: ['display_name', 'categ_id', 'route_ids'], context: { active_test: false } },
    'id',
    [...new Set(movs.map((m) => m.product_id[0]))],
    CHUNK
  );
  const categIds = [...new Set(prods.flatMap((p) => (p.categ_id ? [p.categ_id[0]] : [])))];
  const familias = await familiasDeCategorias(categIds);
  const cats = categIds.length ? await searchReadAll<{ id: number; parent_path: string }>({ model: 'product.category', domain: [['id', 'in', categIds]], fields: ['parent_path'] }) : [];
  const block = new Set(cats.filter((c) => String(c.parent_path ?? '').split('/').includes(String(BLOCK_ESPUMA_CATEG_ID))).map((c) => c.id));
  const meta = new Map(prods.map((p) => [p.id, p]));

  const meses = new Map<string, Map<number, FilaEntrega>>();
  for (const m of movs) {
    const p = meta.get(m.product_id[0]);
    if (!p?.categ_id || !(m.quantity > 0) || block.has(p.categ_id[0])) continue;
    const familia = familias.get(p.categ_id[0]);
    if (!familia || familia === 'otros') continue;
    const pedido = fechaPedido.get(ordenDeLinea.get((m.sale_line_id as [number, string])[0])!);
    if (!pedido) continue;
    const remito = fechaArgentina(m.date);
    const dias = Math.max(0, Math.round((Date.parse(remito) - Date.parse(pedido)) / 86_400_000));
    const mes = remito.slice(0, 7);
    const filas = meses.get(mes) ?? new Map<number, FilaEntrega>();
    meses.set(mes, filas);
    let f = filas.get(p.id);
    if (!f) {
      const ruta = p.categ_id[1].replace(/^All\s*\/\s*/i, '').split('/').map((s) => s.trim());
      f = { id: p.id, nombre: p.display_name, familia, sub: ruta.slice(1).join(' / ') || 'Sin subcategoría', kanban: !p.route_ids.some((r) => mto.has(r)), hist: {} };
      filas.set(p.id, f);
    }
    f.hist[dias] = (f.hist[dias] ?? 0) + m.quantity;
  }
  return new Map([...meses].map(([mes, filas]) => [mes, { mes, filas: [...filas.values()] }]));
}

/** Los 12 meses del año; los que no empezaron vienen vacíos. */
export async function getPedidoRemitoAnio(year: number): Promise<{ year: number; meses: MesEntrega[] }> {
  const actual = mesActual();
  const pasada = () => withTtlCache(`logistica:pedido-remito:${year}`, year < Number(actual.slice(0, 4)) ? TTL_CERRADO_MS : TTL_ABIERTO_MS, () => calcularAnio(year));
  const meses = await Promise.all(
    Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((mes) => {
      const vacio: MesEntrega = { mes, filas: [] };
      if (mes > actual) return Promise.resolve(vacio);
      return conCachePersistente('pedrem1', mes, mes < actual ? TTL_CERRADO_MS : TTL_ABIERTO_MS, async () => (await pasada()).get(mes) ?? vacio);
    })
  );
  return { year, meses };
}
