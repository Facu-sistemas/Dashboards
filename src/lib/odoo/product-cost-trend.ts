import { searchRead, searchReadAll, searchCount, readGroup } from './client';
import { withTtlCache } from '@/lib/cache';
import { monthsBetween, currentMonthKey, lastMonthKeys, monthBounds } from '@/lib/date';
import { OdooError } from './types';
import type { OdooDomain, OdooReadGroupResult } from './types';

/**
 * Tab Comercial > Costos: evolución mensual del costo de un producto.
 *
 * Odoo NO guarda historial del costo estándar (standard_price no tiene tracking ni existe product.price.history en 17), pero
 * cada orden de fabricación terminada deja una capa de valoración (stock.valuation.layer) con el costo unitario al que el
 * producto terminado entró al stock ese día. Con costo estándar, ese valor es el "Costo del producto" que mostraba la lista de
 * materiales en ese momento. El costo de un mes es el promedio ponderado por cantidad de las capas de ese mes; los meses sin
 * producción arrastran el último valor conocido. Solo lectura.
 */

const TEMPLATE = 'product.template';
const TREND_MONTHS = 12;
const COST_SET_TTL_MS = 10 * 60 * 1000;

export type CostSource = 'fabricacion' | 'arrastrado';

export interface ProductCostPoint {
  month: string; // YYYY-MM
  cost: number;
  source: CostSource;
  min?: number;
  max?: number;
  /** Unidades fabricadas en el mes (solo 'fabricacion'). */
  qty?: number;
  /** Cantidad de capas (órdenes) detrás del promedio. */
  count?: number;
}

export interface ProductCostDetail {
  month: string;
  date: string;
  moName: string;
  qty: number;
  unitCost: number;
}

export interface ProductCostTrend {
  productId: number;
  productName: string;
  hasHistory: boolean;
  /** Costo estándar vigente hoy en Odoo (el de la lista de materiales). */
  currentCost: number;
  points: ProductCostPoint[];
  details: ProductCostDetail[];
}

export interface CostProductOption {
  id: number;
  name: string;
  currentCost: number;
}

export interface CostProductPage {
  items: CostProductOption[];
  total: number;
}

const MO_LAYER_DOMAIN: OdooDomain = [
  ['quantity', '>', 0],
  ['stock_move_id.production_id', '!=', false],
];

/** Templates vendibles con al menos una capa de fabricación (los únicos con historial de costo posible). */
async function getTemplateIdsWithCost(): Promise<Set<number>> {
  return withTtlCache('ref:templates-with-cost-history', COST_SET_TTL_MS, async () => {
    type Row = OdooReadGroupResult & { product_id: [number, string] | false };
    const groups = (await readGroup({ model: 'stock.valuation.layer', domain: MO_LAYER_DOMAIN, fields: [], groupBy: ['product_id'] })) as Row[];
    const variantIds = groups.filter((g): g is Row & { product_id: [number, string] } => Boolean(g.product_id)).map((g) => g.product_id[0]);
    if (variantIds.length === 0) return new Set<number>();
    const variants = await searchReadAll<{ id: number; product_tmpl_id: [number, string] }>({
      model: 'product.product',
      domain: [['id', 'in', variantIds]],
      fields: ['product_tmpl_id'],
    });
    return new Set(variants.map((v) => v.product_tmpl_id[0]));
  });
}

export async function searchCostProducts(query: string | undefined, limit: number, offset: number): Promise<CostProductPage> {
  const ids = await getTemplateIdsWithCost();
  const domain: OdooDomain = [
    ['sale_ok', '=', true],
    ['id', 'in', [...ids]],
  ];
  if (query && query.trim()) domain.push(['name', 'ilike', query.trim()]);
  type Row = { id: number; name: string; standard_price: number };
  const [items, total] = await Promise.all([
    searchRead<Row>({ model: TEMPLATE, domain, fields: ['name', 'standard_price'], limit, offset, order: 'name asc' }),
    searchCount(TEMPLATE, domain),
  ]);
  return { items: items.map((r) => ({ id: r.id, name: r.name, currentCost: r.standard_price })), total };
}

export async function getProductCostTrend(templateId: number): Promise<ProductCostTrend> {
  const [tplRows, layers] = await Promise.all([
    searchRead<{ id: number; name: string; standard_price: number }>({ model: TEMPLATE, domain: [['id', '=', templateId]], fields: ['name', 'standard_price'], limit: 1 }),
    searchReadAll<{ id: number; value: number; quantity: number; create_date: string; stock_move_id: [number, string] | false }>({
      model: 'stock.valuation.layer',
      domain: [...MO_LAYER_DOMAIN, ['product_id.product_tmpl_id', '=', templateId]],
      fields: ['value', 'quantity', 'create_date', 'stock_move_id'],
      order: 'create_date asc',
    }),
  ]);
  const tpl = tplRows[0];
  if (!tpl) throw new OdooError(`product.template ${templateId} not found`);

  const base = { productId: templateId, productName: tpl.name, currentCost: tpl.standard_price };
  if (layers.length === 0) return { ...base, hasHistory: false, points: [], details: [] };

  // Nombre de la MO de cada capa: stock.move.production_id.
  const moveIds = [...new Set(layers.flatMap((l) => (l.stock_move_id ? [l.stock_move_id[0]] : [])))];
  const moves = await searchReadAll<{ id: number; production_id: [number, string] | false }>({ model: 'stock.move', domain: [['id', 'in', moveIds]], fields: ['production_id'] });
  const moByMove = new Map(moves.map((m) => [m.id, m.production_id ? m.production_id[1] : '—']));

  const details: ProductCostDetail[] = layers.map((l) => ({
    month: l.create_date.slice(0, 7),
    date: l.create_date,
    moName: l.stock_move_id ? (moByMove.get(l.stock_move_id[0]) ?? '—') : '—',
    qty: l.quantity,
    unitCost: l.value / l.quantity,
  }));

  const byMonth = new Map<string, { value: number; qty: number; min: number; max: number; count: number }>();
  for (const d of details) {
    const m = byMonth.get(d.month) ?? { value: 0, qty: 0, min: Infinity, max: -Infinity, count: 0 };
    m.value += d.unitCost * d.qty;
    m.qty += d.qty;
    m.min = Math.min(m.min, d.unitCost);
    m.max = Math.max(m.max, d.unitCost);
    m.count += 1;
    byMonth.set(d.month, m);
  }

  const months = monthsBetween([...byMonth.keys()].sort()[0]!, currentMonthKey());
  let last: number | undefined;
  const full: ProductCostPoint[] = [];
  for (const month of months) {
    const m = byMonth.get(month);
    if (m) {
      last = m.value / m.qty;
      full.push({ month, cost: last, source: 'fabricacion', min: m.max > m.min ? m.min : undefined, max: m.max > m.min ? m.max : undefined, qty: m.qty, count: m.count });
    } else if (last !== undefined) {
      full.push({ month, cost: last, source: 'arrastrado' });
    }
  }
  return { ...base, hasHistory: true, points: full.slice(-TREND_MONTHS), details };
}

export interface CostMovement {
  id: number;
  name: string;
  /** Último mes con fabricación y su costo promedio. */
  lastMonth: string;
  lastCost: number;
  lastQty: number;
  /** Mes anterior con fabricación (puede ser de hace meses) y su costo; null si es la primera vez que se fabrica en la ventana. */
  prevMonth: string | null;
  prevCost: number | null;
  varPct: number | null;
  /** Costo estándar vigente hoy en Odoo. */
  currentCost: number;
}

export interface CostMovements {
  /** Ventana mirada (meses YYYY-MM, del más viejo al actual). */
  months: string[];
  items: CostMovement[];
}

const MOVEMENT_MONTHS = 8;

/**
 * Novedades de costo: por producto vendible, el costo promedio de cada uno de los últimos 6 meses (capas de fabricación) y la
 * variación entre el último mes fabricado y el anterior con fabricación. Solo entran los que se fabricaron en el mes actual o en
 * el anterior, que es lo "nuevo".
 */
export async function getCostMovements(month?: string): Promise<CostMovements> {
  return withTtlCache(`cost-movements:${month ?? 'reciente'}`, COST_SET_TTL_MS, async () => {
    // Con un mes elegido: productos fabricados ESE mes, comparados contra su fabricación previa de los 7 meses anteriores.
    const [my, mm] = month ? month.split('-').map(Number) : [0, 0];
    const months = lastMonthKeys(MOVEMENT_MONTHS, month ? new Date(Date.UTC(my!, mm! - 1, 1)) : undefined);
    type Row = OdooReadGroupResult & { product_id: [number, string] | false; quantity: number; value: number };
    const perMonth = await Promise.all(
      months.map(async (month) => {
        const { start, endExclusive } = monthBounds(month);
        const rows = (await readGroup({
          model: 'stock.valuation.layer',
          domain: [...MO_LAYER_DOMAIN, ['create_date', '>=', `${start} 00:00:00`], ['create_date', '<', `${endExclusive} 00:00:00`]],
          fields: ['quantity:sum', 'value:sum'],
          groupBy: ['product_id'],
        })) as Row[];
        return { month, rows };
      })
    );

    const variantIds = [...new Set(perMonth.flatMap((m) => m.rows.flatMap((r) => (r.product_id ? [r.product_id[0]] : []))))];
    if (variantIds.length === 0) return { months, items: [] };
    const variants = await searchReadAll<{ id: number; product_tmpl_id: [number, string] }>({ model: 'product.product', domain: [['id', 'in', variantIds]], fields: ['product_tmpl_id'] });
    const tplByVariant = new Map(variants.map((v) => [v.id, v.product_tmpl_id[0]]));

    // template -> mes -> { value, qty }
    const acc = new Map<number, Map<string, { value: number; qty: number }>>();
    for (const { month, rows } of perMonth) {
      for (const r of rows) {
        if (!r.product_id || !r.quantity) continue;
        const tpl = tplByVariant.get(r.product_id[0]);
        if (tpl === undefined) continue;
        const byMonth = acc.get(tpl) ?? new Map();
        const cur = byMonth.get(month) ?? { value: 0, qty: 0 };
        cur.value += r.value;
        cur.qty += r.quantity;
        byMonth.set(month, cur);
        acc.set(tpl, byMonth);
      }
    }

    const templates = await searchReadAll<{ id: number; name: string; standard_price: number }>({
      model: TEMPLATE,
      domain: [['sale_ok', '=', true], ['id', 'in', [...acc.keys()]]],
      fields: ['name', 'standard_price'],
    });

    const recent = new Set(month ? [month] : months.slice(-2));
    const items: CostMovement[] = [];
    for (const t of templates) {
      const byMonth = acc.get(t.id)!;
      const withData = months.filter((m) => byMonth.has(m));
      const last = withData[withData.length - 1];
      if (!last || !recent.has(last)) continue;
      const prev = withData[withData.length - 2] ?? null;
      const l = byMonth.get(last)!;
      const p = prev ? byMonth.get(prev)! : null;
      const lastCost = l.value / l.qty;
      const prevCost = p ? p.value / p.qty : null;
      items.push({ id: t.id, name: t.name, lastMonth: last, lastCost, lastQty: l.qty, prevMonth: prev, prevCost, varPct: prevCost ? (lastCost / prevCost - 1) * 100 : null, currentCost: t.standard_price });
    }
    items.sort((a, b) => Math.abs(b.varPct ?? 0) - Math.abs(a.varPct ?? 0) || a.name.localeCompare(b.name));
    return { months, items };
  });
}
