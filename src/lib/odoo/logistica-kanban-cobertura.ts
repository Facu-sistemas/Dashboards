import { readGroup, searchReadAll, searchReadPorLotes } from './client';
import type { OdooDomain } from './types';
import { conCachePersistente } from '@/lib/cache-persistente';
import { addDaysIso } from '@/lib/date';
import { COLCHONES_CATEG_IDS, getArgentinaTodayIso } from './oee';
import { familiasDeCategorias } from './logistica-rotacion-politica';
import { BLOCK_ESPUMA_CATEG_ID } from './logistica-demora-despacho';
import { clasificarProducto, VENTANA_DEMANDA_DIAS, type ClasificacionManual, type ProductoClasificado, type ProductoDemanda } from '@/lib/kanban-cobertura';
import exclusivos from '@/data/kanban-exclusivos.json';

/**
 * Cobertura de demanda del Kanban y exclusivos. Solo lectura.
 *  - Demanda = unidades pedidas en pedidos de venta confirmados (sale / done), por fecha de confirmación del pedido, ventana móvil de 90
 *    días que incluye la fecha de corte. Es lo pedido, no lo despachado: un quiebre no oculta demanda.
 *  - Historial de clientes = unidades pedidas en 12 meses móviles por cliente comercial raíz (res.partner.commercial_partner_id), así las
 *    sedes y razones sociales de un mismo cliente se consolidan. Se usan pedidos y no remitos: es lo que mide la demanda.
 *  - Universo = producto terminado de la macro Colchones (espuma, EPS, resortes y bases), sin bloques de espuma, PI ni servicios.
 *  - Política actual: Kanban = sin la ruta MTO en Odoo hoy (no hay historial de política). No se modifica ninguna ficha ni ruta.
 */

const CHUNK = 400;
const ARG_UTC_OFFSET_H = 3;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

export interface CoberturaKanbanData {
  corte: string;
  hoy: boolean;
  generado: string;
  productos: ProductoClasificado[];
  ventanaDias: number;
}

interface GrupoLinea extends Record<string, unknown> {
  product_id: [number, string] | false;
  order_partner_id: [number, string] | false;
  product_uom_qty: number;
}

const inicioDiaUtc = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;

export function getCoberturaKanban(corte: string): Promise<CoberturaKanbanData> {
  const hoy = getArgentinaTodayIso();
  const c = corte > hoy ? hoy : corte;
  return conCachePersistente(`kcob1-${c}`, c.slice(0, 7), c >= hoy ? TTL_ABIERTO_MS : TTL_CERRADO_MS, () => calcular(c, hoy));
}

async function lineasPedidas(desdeIso: string, hastaExclIso: string) {
  const dominio: OdooDomain = [
    ['order_id.state', 'in', ['sale', 'done']],
    ['order_id.date_order', '>=', inicioDiaUtc(desdeIso)],
    ['order_id.date_order', '<', inicioDiaUtc(hastaExclIso)],
    ['product_id.categ_id', 'child_of', COLCHONES_CATEG_IDS],
  ];
  return (await readGroup({ model: 'sale.order.line', domain: dominio, fields: ['product_uom_qty'], groupBy: ['product_id', 'order_partner_id'], lazy: false })) as unknown as GrupoLinea[];
}

async function calcular(corte: string, hoy: string): Promise<CoberturaKanbanData> {
  const hastaExcl = addDaysIso(corte, 1);
  const [g90, g12] = await Promise.all([lineasPedidas(addDaysIso(hastaExcl, -VENTANA_DEMANDA_DIAS), hastaExcl), lineasPedidas(addDaysIso(hastaExcl, -365), hastaExcl)]);

  const pids = [...new Set([...g90, ...g12].flatMap((g) => (g.product_id ? [g.product_id[0]] : [])))];
  const rutas = await searchReadAll<{ id: number; name: string } & Record<string, unknown>>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } });
  const rutasMto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  const fichas = await searchReadPorLotes<{ id: number; display_name: string; categ_id: [number, string] | false; route_ids: number[] } & Record<string, unknown>>(
    { model: 'product.product', fields: ['display_name', 'categ_id', 'route_ids'], context: { active_test: false } },
    'id',
    pids,
    CHUNK
  );
  const categIds = [...new Set(fichas.flatMap((r) => (r.categ_id ? [r.categ_id[0]] : [])))];
  const familias = await familiasDeCategorias(categIds);
  const bloques = new Set<number>();
  if (categIds.length) {
    const cats = await searchReadAll<{ id: number; parent_path: string } & Record<string, unknown>>({ model: 'product.category', domain: [['id', 'in', categIds]], fields: ['parent_path'] });
    for (const x of cats) if (String(x.parent_path ?? '').split('/').includes(String(BLOCK_ESPUMA_CATEG_ID))) bloques.add(x.id);
  }

  // Cliente comercial raíz de cada contacto que pidió.
  const partnerIds = [...new Set(g12.flatMap((g) => (g.order_partner_id ? [g.order_partner_id[0]] : [])))];
  const partners = await searchReadPorLotes<{ id: number; commercial_partner_id: [number, string] | false } & Record<string, unknown>>(
    { model: 'res.partner', fields: ['commercial_partner_id'], context: { active_test: false } },
    'id',
    partnerIds,
    CHUNK
  );
  const raiz = new Map(partners.map((p) => [p.id, p.commercial_partner_id ? { id: p.commercial_partner_id[0], nombre: p.commercial_partner_id[1] } : null]));

  const productos = new Map<number, ProductoDemanda>();
  for (const f of fichas) {
    const fam = f.categ_id ? familias.get(f.categ_id[0]) : undefined;
    if (!f.categ_id || fam !== 'colchones' || bloques.has(f.categ_id[0])) continue;
    productos.set(f.id, {
      id: f.id,
      nombre: f.display_name,
      categoria: f.categ_id[1].replace(/^All\s*\/\s*/i, '').trim(),
      kanban: !f.route_ids.some((x) => rutasMto.has(x)),
      demanda90: 0,
      clientes12m: [],
    });
  }
  for (const g of g90) {
    const p = g.product_id ? productos.get(g.product_id[0]) : undefined;
    if (p) p.demanda90 += Number(g.product_uom_qty) || 0;
  }
  for (const g of g12) {
    const p = g.product_id ? productos.get(g.product_id[0]) : undefined;
    if (!p || !g.order_partner_id) continue;
    const r = raiz.get(g.order_partner_id[0]) ?? { id: g.order_partner_id[0], nombre: g.order_partner_id[1] };
    const c = p.clientes12m.find((x) => x.id === r.id);
    const u = Number(g.product_uom_qty) || 0;
    if (c) c.unidades += u;
    else p.clientes12m.push({ id: r.id, nombre: r.nombre, unidades: u });
  }
  const manual = exclusivos as unknown as ClasificacionManual;
  const clasificados = [...productos.values()]
    .filter((p) => p.demanda90 > 0 || p.clientes12m.length > 0)
    .map((p) => clasificarProducto(p, manual))
    .sort((a, b) => b.demanda90 - a.demanda90);
  return { corte, hoy: corte >= hoy, generado: new Date().toISOString(), productos: clasificados, ventanaDias: VENTANA_DEMANDA_DIAS };
}
