import { readGroup, searchCount, searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { addDaysIso, lastMonthKeys, monthBounds } from '@/lib/date';
import { getArgentinaTodayIso, COLCHONES_CATEG_IDS, LIVING_CATEG_IDS } from './oee';
import type { OdooDomain } from './types';

export type DespachoEstado = 'assigned' | 'confirmed' | 'waiting';

export interface DespachoPendiente {
  id: number;
  name: string;
  cliente: string;
  origen: string;
  almacen: string;
  estado: DespachoEstado;
  fechaProgramada: string;
  diasAtraso: number;
  /** Unidades de colchón pendientes en este picking. */
  colchones: number;
  /** Unidades equivalentes (UE) de sillón pendientes en este picking. */
  sillonesEq: number;
}

export interface DespachosAntiguedadBucket {
  label: string;
  count: number;
}

export interface DespachosData {
  hoy: string;
  pendientes: DespachoPendiente[];
  porEstado: Record<DespachoEstado, number>;
  atrasados: number;
  /** Totales pendientes de recolectar (suma de todos los pickings pendientes). */
  colchonesPendientes: number;
  sillonesEqPendientes: number;
  /** Parte de los totales anteriores que corresponde a pedidos "Pendiente de aprobación" (todavía sin WH/PICK). */
  colchonesPorAprobar: number;
  sillonesEqPorAprobar: number;
  /** Del pendiente de ventas, cuánto ya está fabricado (stock físico a mano, tope = lo pendiente por producto). */
  colchonesFabricados: number;
  sillonesEqFabricados: number;
  /** Stock físico total (a mano) de cada categoría, haya pendiente o no. Sillones en UE. */
  stockColchones: number;
  stockSillonesEq: number;
  antiguedad: DespachosAntiguedadBucket[];
  despachados30d: number;
  despachadosMensual: { month: string; count: number }[];
}

/**
 * Pickings WH/PICK (tipo de operación "Recolectar", id 3: WH/Existencias → WH/Salida).
 * Se usan en lugar de los remitos WH/OUT: el pendiente real de depósito es lo que
 * todavía no se recolectó. Mismo id que usa Logística > Avance de carga.
 */
const PICKING_TYPE_RECOLECTAR = 3;
const OUTGOING: OdooDomain = [['picking_type_id', '=', PICKING_TYPE_RECOLECTAR]];
/** Categorías de colchones (incluye Bases, 8): así coincide con el "Cant. por entregar" de Colchones en Análisis de ventas de Odoo. */
const COLCHON_UNIDAD_CATEG_IDS = COLCHONES_CATEG_IDS;

interface MoveRow extends Record<string, unknown> {
  picking_id: [number, string] | false;
  product_id: [number, string];
  product_uom_qty: number;
}
interface ProductRow extends Record<string, unknown> {
  id: number;
  x_studio_equivalente_produccion: number;
  categ_id: [number, string];
}

interface PickingRow extends Record<string, unknown> {
  id: number;
  name: string;
  partner_id: [number, string] | false;
  origin: string | false;
  picking_type_id: [number, string] | false;
  state: DespachoEstado;
  scheduled_date: string;
}

function diasEntre(desdeIso: string, hastaIso: string): number {
  const a = Date.parse(`${desdeIso}T00:00:00Z`);
  const b = Date.parse(`${hastaIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

const BUCKETS: { label: string; max: number }[] = [
  { label: 'Al día (no vencido)', max: 0 },
  { label: '1 a 7 días', max: 7 },
  { label: '8 a 30 días', max: 30 },
  { label: '31 a 90 días', max: 90 },
  { label: 'Más de 90 días', max: Infinity },
];

/**
 * Colchones (unidades) y sillones (UE) por entregar según Ventas > Análisis de ventas
 * (`sale.report`.qty_to_deliver), con el mismo filtro de Odoo: pedidos que no estén en
 * borrador, enviados ni cancelados. Incluye los "Pendiente de aprobación", que todavía no
 * tienen WH/PICK, por eso se informan aparte en `*PorAprobar`.
 */
async function getPendienteVentas() {
  const rows = await readGroup({
    model: 'sale.report',
    domain: [
      ['state', 'not in', ['draft', 'sent', 'cancel']],
      ['categ_id', 'in', [...COLCHONES_CATEG_IDS, ...LIVING_CATEG_IDS]],
    ],
    fields: ['qty_to_deliver:sum'],
    groupBy: ['product_id', 'state'],
    lazy: false,
  });
  const products = await searchReadAll<ProductRow>({
    model: 'product.product',
    domain: [['id', 'in', [...new Set(rows.flatMap((r) => (r.product_id ? [(r.product_id as [number, string])[0]] : [])))]]],
    fields: ['x_studio_equivalente_produccion', 'categ_id'],
    context: { active_test: false },
  });
  const productById = new Map(products.map((p) => [p.id, p]));
  const out = {
    colchones: 0, sillonesEq: 0, colchonesPorAprobar: 0, sillonesEqPorAprobar: 0,
    colchonesFabricados: 0, sillonesEqFabricados: 0, stockColchones: 0, stockSillonesEq: 0,
  };
  const pendientePorProducto = new Map<number, number>();
  for (const r of rows) {
    const pid = r.product_id ? (r.product_id as [number, string])[0] : undefined;
    const prod = pid !== undefined ? productById.get(pid) : undefined;
    if (!prod || pid === undefined) continue;
    const qty = Number(r.qty_to_deliver) || 0;
    pendientePorProducto.set(pid, (pendientePorProducto.get(pid) ?? 0) + qty);
    const porAprobar = r.state === 'pending_approval';
    if (COLCHONES_CATEG_IDS.includes(prod.categ_id[0])) {
      out.colchones += qty;
      if (porAprobar) out.colchonesPorAprobar += qty;
    } else if (LIVING_CATEG_IDS.includes(prod.categ_id[0])) {
      const ue = qty * (prod.x_studio_equivalente_produccion || 0);
      out.sillonesEq += ue;
      if (porAprobar) out.sillonesEqPorAprobar += ue;
    }
  }

  // Stock físico a mano de todos los productos de ambas categorías.
  const stock = await searchReadAll<ProductRow & { qty_available: number }>({
    model: 'product.product',
    domain: [['categ_id', 'in', [...COLCHONES_CATEG_IDS, ...LIVING_CATEG_IDS]], ['qty_available', '>', 0]],
    fields: ['x_studio_equivalente_produccion', 'categ_id', 'qty_available'],
    context: { active_test: false },
  });
  for (const p of stock) {
    const esColchon = COLCHONES_CATEG_IDS.includes(p.categ_id[0]);
    const peso = esColchon ? 1 : p.x_studio_equivalente_produccion || 0;
    const aMano = p.qty_available;
    const cubierto = Math.min(pendientePorProducto.get(p.id) ?? 0, aMano) * peso;
    if (esColchon) {
      out.stockColchones += aMano;
      out.colchonesFabricados += cubierto;
    } else {
      out.stockSillonesEq += aMano * peso;
      out.sillonesEqFabricados += cubierto;
    }
  }
  return out;
}

/** Se abre en el servidor al entrar a la pestaña: sin caché cada visita repetía ~10 consultas a Odoo. */
export const getDespachosData = (): Promise<DespachosData> => withTtlCache('logistica:despachos', 2 * 60_000, calcularDespachos);

async function calcularDespachos(): Promise<DespachosData> {
  const hoy = getArgentinaTodayIso();
  const meses = lastMonthKeys(6);

  const [rows, despachados30d, mensual, ventas, moves] = await Promise.all([
    searchReadAll<PickingRow>({
      model: 'stock.picking',
      domain: [...OUTGOING, ['state', 'in', ['assigned', 'confirmed', 'waiting']]],
      fields: ['name', 'partner_id', 'origin', 'picking_type_id', 'state', 'scheduled_date'],
      order: 'scheduled_date asc',
    }),
    searchCount('stock.picking', [...OUTGOING, ['state', '=', 'done'], ['date_done', '>=', `${addDaysIso(hoy, -30)} 00:00:00`]]),
    Promise.all(
      meses.map(async (month) => {
        const { start, endExclusive } = monthBounds(month);
        const count = await searchCount('stock.picking', [
          ...OUTGOING,
          ['state', '=', 'done'],
          ['date_done', '>=', `${start} 00:00:00`],
          ['date_done', '<', `${endExclusive} 00:00:00`],
        ]);
        return { month, count };
      })
    ),
    getPendienteVentas(),
    // Colchones y sillones (UE) pendientes: demanda de los movimientos de los pickings pendientes.
    searchReadAll<MoveRow>({
      model: 'stock.move',
      domain: [
        ['picking_id.picking_type_id', '=', PICKING_TYPE_RECOLECTAR],
        ['picking_id.state', 'in', ['assigned', 'confirmed', 'waiting']],
        ['state', 'not in', ['done', 'cancel']],
      ],
      fields: ['picking_id', 'product_id', 'product_uom_qty'],
    }),
  ]);
  const productIds = [...new Set(moves.map((m) => m.product_id[0]))];
  const products = productIds.length
    ? await searchReadAll<ProductRow>({
        model: 'product.product',
        domain: [['id', 'in', productIds]],
        fields: ['x_studio_equivalente_produccion', 'categ_id'],
        context: { active_test: false },
      })
    : [];
  const productById = new Map(products.map((p) => [p.id, p]));
  const porPicking = new Map<number, { colchones: number; sillonesEq: number }>();
  for (const m of moves) {
    if (!m.picking_id) continue;
    const prod = productById.get(m.product_id[0]);
    if (!prod) continue;
    const acc = porPicking.get(m.picking_id[0]) ?? { colchones: 0, sillonesEq: 0 };
    const categ = prod.categ_id[0];
    if (COLCHON_UNIDAD_CATEG_IDS.includes(categ)) acc.colchones += m.product_uom_qty;
    else if (LIVING_CATEG_IDS.includes(categ)) acc.sillonesEq += m.product_uom_qty * (prod.x_studio_equivalente_produccion || 0);
    porPicking.set(m.picking_id[0], acc);
  }

  const pendientes: DespachoPendiente[] = rows.map((r) => {
    const fecha = r.scheduled_date.slice(0, 10);
    const u = porPicking.get(r.id);
    return {
      colchones: u?.colchones ?? 0,
      sillonesEq: u?.sillonesEq ?? 0,
      id: r.id,
      name: r.name,
      cliente: r.partner_id ? r.partner_id[1] : '—',
      origen: r.origin || '—',
      almacen: r.picking_type_id ? r.picking_type_id[1].split(':')[0]! : '—',
      estado: r.state,
      fechaProgramada: fecha,
      diasAtraso: Math.max(0, diasEntre(fecha, hoy)),
    };
  });

  const porEstado: Record<DespachoEstado, number> = { assigned: 0, confirmed: 0, waiting: 0 };
  for (const p of pendientes) porEstado[p.estado]++;

  const antiguedad = BUCKETS.map((b) => ({ label: b.label, count: 0 }));
  for (const p of pendientes) {
    const idx = BUCKETS.findIndex((b) => p.diasAtraso <= b.max);
    antiguedad[idx]!.count++;
  }

  return {
    hoy,
    pendientes,
    porEstado,
    atrasados: pendientes.filter((p) => p.diasAtraso > 0).length,
    colchonesPendientes: ventas.colchones,
    sillonesEqPendientes: ventas.sillonesEq,
    colchonesPorAprobar: ventas.colchonesPorAprobar,
    sillonesEqPorAprobar: ventas.sillonesEqPorAprobar,
    colchonesFabricados: ventas.colchonesFabricados,
    sillonesEqFabricados: ventas.sillonesEqFabricados,
    stockColchones: ventas.stockColchones,
    stockSillonesEq: ventas.stockSillonesEq,
    antiguedad,
    despachados30d,
    despachadosMensual: mensual,
  };
}
