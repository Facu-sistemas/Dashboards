// Alertas de planificación (solo lectura, search_read). Dos chequeos que Odoo no avisa por sí solo:
//
// 1. Insumos con consumo escondido: las MO sin planificar tienen planning_date = 2100-01-01 (módulo mrp_estimated_time) y la
//    automatización "Asignar fecha programada" copia esa fecha al inicio, así que sus consumos de materia prima quedan fechados en 2100.
//    El pronóstico de Odoo los suma, pero el reabastecimiento (que mira un horizonte de días) no. Se marca el insumo cuando el
//    pronóstico total queda debajo del mínimo de su regla (o en negativo) y SIN ese consumo de 2100 no lo estaría: o sea, el
//    reabastecimiento no ve la falta.
//
// 2. Piezas sin orden: la regla MTO hacia producción es "tomar del stock y si no hay, fabricar". Si al crear la MO había stock
//    sobrante de una pieza intermedia (tapa, banda, placa…), no se genera la MO hija; si después otra orden se lleva ese stock, la MO
//    queda esperando una pieza que nadie va a fabricar (caso TAPA COMFORT 80X190 / WH/MO/222023, nov-2026).
import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';

const TTL_MS = 5 * 60 * 1000;
/** Fecha "sin planificar" del módulo de planificación; los consumos de esas MO quedan en este año. */
const DESDE_SIN_PLANIFICAR = '2099-01-01';
const MTO_ROUTE_NAME = 'Replenish on Order (MTO)';

export interface OrdenConsumo {
  mo: string;
  producto: string;
  origen: string | null;
  /** YYYY-MM-DD */
  creada: string;
  cantidad: number;
}

export interface InsumoEscondido {
  productId: number;
  nombre: string;
  uom: string;
  stock: number;
  entrante: number;
  /** Pronóstico de Odoo (stock + entrante − saliente, incluye lo sin planificar). */
  pronostico: number;
  sinPlanificar: number;
  /** Lo que ve el reabastecimiento: pronóstico sin el consumo de 2100. */
  pronosticoVisible: number;
  /** Suma de los mínimos de sus reglas de reabastecimiento (0 si no tiene). */
  minimo: number;
  estado: 'falta' | 'bajo-minimo';
  ordenes: OrdenConsumo[];
}

export interface PiezaSinOrden {
  moveId: number;
  mo: string;
  moProducto: string;
  moOrigen: string | null;
  /** YYYY-MM-DD */
  moCreada: string;
  pieza: string;
  uom: string;
  necesita: number;
  reservado: number;
  stockPieza: number;
  pronosticoPieza: number;
}

export interface AlertasPlanificacion {
  insumos: InsumoEscondido[];
  piezas: PiezaSinOrden[];
  leidoEn: string;
}

type M2O = [number, string] | false;
type MoveRow = { id: number; product_id: [number, string]; product_qty: number; quantity: number; raw_material_production_id: [number, string]; product_uom: M2O };
type ProdRow = { id: number; display_name: string; qty_available: number; incoming_qty: number; virtual_available: number; uom_id: M2O; route_ids: number[] };
type MoRow = { id: number; name: string; product_id: [number, string]; origin: string | false; create_date: string };
type OpRow = { product_id: [number, string]; product_min_qty: number };

const r2 = (x: number) => Math.round(x * 100) / 100;
const nombreDe = (m: M2O) => (m ? m[1] : '');

async function leerMos(ids: number[]): Promise<Map<number, MoRow>> {
  if (!ids.length) return new Map();
  const rows = await searchReadAll<MoRow>({ model: 'mrp.production', domain: [['id', 'in', ids]], fields: ['name', 'product_id', 'origin', 'create_date'] });
  return new Map(rows.map((r) => [r.id, r]));
}

async function leerProductos(ids: number[]): Promise<Map<number, ProdRow>> {
  if (!ids.length) return new Map();
  const rows = await searchReadAll<ProdRow>({
    model: 'product.product',
    domain: [['id', 'in', ids]],
    fields: ['display_name', 'qty_available', 'incoming_qty', 'virtual_available', 'uom_id', 'route_ids'],
    context: { active_test: false },
  });
  return new Map(rows.map((r) => [r.id, r]));
}

async function insumosEscondidos(): Promise<InsumoEscondido[]> {
  const moves = await searchReadAll<MoveRow>({
    model: 'stock.move',
    domain: [
      ['raw_material_production_id', '!=', false],
      ['state', 'not in', ['draft', 'done', 'cancel']],
      ['date', '>=', DESDE_SIN_PLANIFICAR],
      ['product_id.purchase_ok', '=', true],
    ],
    fields: ['product_id', 'product_qty', 'quantity', 'raw_material_production_id', 'product_uom'],
  });
  if (!moves.length) return [];

  const porProducto = new Map<number, MoveRow[]>();
  for (const m of moves) porProducto.set(m.product_id[0], [...(porProducto.get(m.product_id[0]) ?? []), m]);
  const pids = [...porProducto.keys()];

  const [prods, ops] = await Promise.all([
    leerProductos(pids),
    searchReadAll<OpRow>({ model: 'stock.warehouse.orderpoint', domain: [['product_id', 'in', pids]], fields: ['product_id', 'product_min_qty'] }),
  ]);
  const minimo = new Map<number, number>();
  for (const o of ops) minimo.set(o.product_id[0], (minimo.get(o.product_id[0]) ?? 0) + o.product_min_qty);

  const candidatos: { p: ProdRow; ms: MoveRow[]; sinPlan: number; umbral: number }[] = [];
  for (const [pid, ms] of porProducto) {
    const p = prods.get(pid);
    if (!p) continue;
    const sinPlan = ms.reduce((s, m) => s + m.product_qty, 0);
    const umbral = minimo.get(pid) ?? 0;
    const v = p.virtual_available;
    // Alerta solo si el consumo sin planificar es lo que lo hunde: con todo queda debajo, sin él no.
    if (v < umbral && v + sinPlan >= umbral) candidatos.push({ p, ms, sinPlan, umbral });
  }

  const mos = await leerMos([...new Set(candidatos.flatMap((c) => c.ms.map((m) => m.raw_material_production_id[0])))]);
  return candidatos
    .map(({ p, ms, sinPlan, umbral }) => ({
      productId: p.id,
      nombre: p.display_name,
      uom: nombreDe(p.uom_id),
      stock: r2(p.qty_available),
      entrante: r2(p.incoming_qty),
      pronostico: r2(p.virtual_available),
      sinPlanificar: r2(sinPlan),
      pronosticoVisible: r2(p.virtual_available + sinPlan),
      minimo: r2(umbral),
      estado: (p.virtual_available < 0 ? 'falta' : 'bajo-minimo') as InsumoEscondido['estado'],
      ordenes: ms
        .map((m) => {
          const mo = mos.get(m.raw_material_production_id[0]);
          return {
            mo: m.raw_material_production_id[1],
            producto: mo ? mo.product_id[1] : '',
            origen: mo && mo.origin ? mo.origin : null,
            creada: mo ? mo.create_date.slice(0, 10) : '',
            cantidad: r2(m.product_qty),
          };
        })
        .sort((a, b) => a.creada.localeCompare(b.creada)),
    }))
    .sort((a, b) => (a.estado === b.estado ? a.pronostico - a.minimo - (b.pronostico - b.minimo) : a.estado === 'falta' ? -1 : 1));
}

async function piezasSinOrden(): Promise<PiezaSinOrden[]> {
  const routes = await searchReadAll<{ id: number }>({ model: 'stock.route', domain: [['name', '=', MTO_ROUTE_NAME]], fields: ['id'] });
  const mto = new Set(routes.map((r) => r.id));
  if (!mto.size) return [];

  // Consumos de MO en curso que se toman del stock, sin orden que los abastezca y todavía sin reservar completos.
  const moves = await searchReadAll<MoveRow>({
    model: 'stock.move',
    domain: [
      ['raw_material_production_id', '!=', false],
      ['raw_material_production_id.state', 'in', ['confirmed', 'progress']],
      ['procure_method', '=', 'make_to_stock'],
      ['move_orig_ids', '=', false],
      ['state', 'in', ['confirmed', 'partially_available']],
    ],
    fields: ['product_id', 'product_qty', 'quantity', 'raw_material_production_id', 'product_uom'],
  });
  if (!moves.length) return [];

  const prods = await leerProductos([...new Set(moves.map((m) => m.product_id[0]))]);
  // Pieza intermedia (tiene la ruta MTO) cuyo pronóstico da negativo: no hay stock ni orden que la cubra.
  const hits = moves.filter((m) => {
    const p = prods.get(m.product_id[0]);
    return p && p.route_ids.some((r) => mto.has(r)) && p.virtual_available < 0;
  });
  const mos = await leerMos([...new Set(hits.map((m) => m.raw_material_production_id[0]))]);
  return hits
    .map((m) => {
      const p = prods.get(m.product_id[0])!;
      const mo = mos.get(m.raw_material_production_id[0]);
      return {
        moveId: m.id,
        mo: m.raw_material_production_id[1],
        moProducto: mo ? mo.product_id[1] : '',
        moOrigen: mo && mo.origin ? mo.origin : null,
        moCreada: mo ? mo.create_date.slice(0, 10) : '',
        pieza: p.display_name,
        uom: nombreDe(p.uom_id),
        necesita: r2(m.product_qty),
        reservado: r2(m.quantity),
        stockPieza: r2(p.qty_available),
        pronosticoPieza: r2(p.virtual_available),
      };
    })
    .sort((a, b) => a.moCreada.localeCompare(b.moCreada));
}

export function getAlertasPlanificacion(): Promise<AlertasPlanificacion> {
  return withTtlCache('alertas-planificacion', TTL_MS, async () => {
    const [insumos, piezas] = await Promise.all([insumosEscondidos(), piezasSinOrden()]);
    return { insumos, piezas, leidoEn: new Date().toISOString() };
  });
}
