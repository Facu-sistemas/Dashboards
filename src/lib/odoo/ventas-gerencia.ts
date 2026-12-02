import { searchReadAll } from './client';
import { getObjetivosGerencia } from './gerencia-objetivos';
import { getDiasHabiles } from './business-calendar';
import { getArgentinaTodayIso } from './oee';
import { getEquivalenteByTemplate, getTemplateIdByVariant } from './producto-equivalente';
import type { OdooDomain } from './types';

/**
 * "Ventas" (Gerencia General) — real figures come straight from Odoo
 * (`sale.order.line`, confirmed orders only), only the monthly objetivo
 * comes from the manually-typed Odoo dashboard (see gerencia-objetivos.ts).
 *
 * Sillones ("Sillones eq.") = Sillon/Lean + Sillon/Tradicional +
 * Sillon/Deliveries, ponderado por `x_studio_equivalente_produccion` (ver
 * producto-equivalente.ts) — NOT a plain unit count. Confirmed live
 * (2026-09-18) against the hand-typed historical reference (Agosto, celda
 * K61 de la planilla vieja = 1281): raw units land ~30% off, this UE-
 * weighted combo lands at 1279,8 (<0,1% off). Sillon/Accesorio is left out
 * on purpose — it has no UE value loaded (multiplies to 0 anyway).
 *
 * Colchones deliberately does NOT reuse `COLCHONES_CONFIG`
 * (top-products.ts): its excludeCategIds strips category id 6 ("Colchones
 * / Espuma"), tuned for the Top-Productos ranking use case, but that's the
 * BULK of real colchón sales (~59k of ~75k units in a live 2026 Ene-Sep
 * check) — reusing it here undercounted "Colchones" by ~16x. Plain
 * `categ_id child_of 5`, no exclusions, matched the reference total
 * within ~2%.
 *
 * Category ids confirmed live in Odoo (2026-09-18) via `product.category`.
 * Block (kg) = "PI / Block Espuma" (id 26, under "PI" id 15 — Producto
 * Intermedio, the foam block sold by weight before being cut).
 *
 * Reventa $ = "Reventa" (id 11, root) — third-party goods (almohadas,
 * mesas, poltronas, colchones/sillones "de reventa", masajeadores) —
 * but deliberately sourced from posted customer INVOICES
 * (`account.move.line`, by `invoice_date`), not from `sale.order.line`
 * like the other three. Confirmed live: the historical reference sheet's
 * own code literally reuses Facturación's Reventa row for Ventas
 * (`R.vRev = R.fpRev` in public/data/tabla.gs) — these resale items are
 * apparently invoiced well after the order date, so bucketing by
 * `sale.order.date_order` landed ~23% off (Agosto: sale-order-based gave
 * $17,8M vs. the reference's $14,49M); bucketing by `invoice_date`
 * instead gives $14,56M — within 0,5%.
 */
const SILLONES_CATEG_IDS = [3, 2, 16]; // Lean, Tradicional, Deliveries
const COLCHONES_CATEG_ID = 5;
const BLOCK_CATEG_ID = 26;
const REVENTA_CATEG_ID = 11;

export interface VentasGerenciaResult {
  year: number;
  /** 12 "YYYY-MM" keys, Ene..Dic of `year`. */
  months: string[];
  /** How many months (from Enero) actually happened already, per Argentina's wall-clock today. */
  mesesConDatos: number;
  diasTranscurridos: number[];
  diasTotal: number[];
  /** Sillones y colchones en las dos medidas — el objetivo de la planilla está en UE para sillones y en unidades para colchones. */
  real: { sillonesUE: number[]; sillonesCant: number[]; colchonesUE: number[]; colchonesCant: number[]; block: number[]; reventa: number[] };
  objetivo: { sillones: number[]; colchones: number[]; block: number[]; reventa: number[] };
  /** Columna "Total" de la planilla de objetivos — el consensuado del año completo, tal cual está cargado en Odoo (no una suma de los 12 meses de acá). */
  objetivoTotalAnual: { sillones: number; colchones: number; block: number; reventa: number };
}

type Line = { order_id: [number, string]; product_uom_qty: number; price_subtotal: number };

async function monthlyQtyByCategory(domain: OdooDomain, start: string, endExclusive: string, valueField: 'product_uom_qty' | 'price_subtotal'): Promise<Map<string, number>> {
  const lines = await searchReadAll<Line>({
    model: 'sale.order.line',
    domain: [...domain, ['order_id.date_order', '>=', start], ['order_id.date_order', '<', endExclusive]],
    fields: ['order_id', 'product_uom_qty', 'price_subtotal'],
  });
  if (lines.length === 0) return new Map();

  const orderIds = [...new Set(lines.map((l) => l.order_id[0]))];
  // read_group can't combine a related-field traversal ("order_id.date_order")
  // with a date-granularity groupBy — same limitation sales-mix.ts already
  // works around (see getMonthlyUnitsSold): join order dates in memory instead.
  const orders = await searchReadAll<{ id: number; date_order: string }>({
    model: 'sale.order',
    domain: [['id', 'in', orderIds]],
    fields: ['date_order'],
  });
  const dateByOrder = new Map(orders.map((o) => [o.id, o.date_order]));

  const byMonth = new Map<string, number>();
  for (const line of lines) {
    const dateOrder = dateByOrder.get(line.order_id[0]);
    if (!dateOrder) continue;
    const month = dateOrder.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + line[valueField]);
  }
  return byMonth;
}

function toMonthlyArray(byMonth: Map<string, number>, months: string[]): number[] {
  return months.map((m) => byMonth.get(m) ?? 0);
}

type InvoiceLine = { invoice_date: string; price_subtotal: number };

/** Reventa $ — facturado (no vendido), ver el comentario grande de arriba del archivo. */
async function monthlyInvoicedByCategory(categId: number, start: string, endExclusive: string): Promise<Map<string, number>> {
  const lines = await searchReadAll<InvoiceLine>({
    model: 'account.move.line',
    domain: [
      ['move_id.move_type', '=', 'out_invoice'],
      ['move_id.state', '=', 'posted'],
      ['product_id.categ_id', 'child_of', categId],
      ['move_id.invoice_date', '>=', start],
      ['move_id.invoice_date', '<', endExclusive],
    ],
    fields: ['invoice_date', 'price_subtotal'],
  });
  const byMonth = new Map<string, number>();
  for (const line of lines) {
    const month = line.invoice_date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + line.price_subtotal);
  }
  return byMonth;
}

type QtyLine = { order_id: [number, string]; product_id: [number, string]; product_uom_qty: number };

/**
 * Cantidad (unidades crudas) y Unidad Equivalente (cantidad ×
 * `x_studio_equivalente_produccion`) por mes, en una sola pasada — la
 * pestaña tiene un toggle para ver una u otra. Sillones y colchones tienen
 * el campo cargado (confirmado en vivo 2026-09-29: 0 líneas de colchones de
 * Agosto sin valor).
 */
async function monthlyCantidadYUE(domain: OdooDomain, start: string, endExclusive: string): Promise<{ cant: Map<string, number>; ue: Map<string, number> }> {
  const lines = await searchReadAll<QtyLine>({
    model: 'sale.order.line',
    domain: [['order_id.state', '=', 'sale'], ...domain, ['order_id.date_order', '>=', start], ['order_id.date_order', '<', endExclusive]],
    fields: ['order_id', 'product_id', 'product_uom_qty'],
  });
  if (lines.length === 0) return { cant: new Map(), ue: new Map() };

  const orderIds = [...new Set(lines.map((l) => l.order_id[0]))];
  const orders = await searchReadAll<{ id: number; date_order: string }>({
    model: 'sale.order',
    domain: [['id', 'in', orderIds]],
    fields: ['date_order'],
  });
  const dateByOrder = new Map(orders.map((o) => [o.id, o.date_order]));

  const variantIds = [...new Set(lines.map((l) => l.product_id[0]))];
  const templateIdByVariant = await getTemplateIdByVariant(variantIds);
  const templateIds = [...new Set([...templateIdByVariant.values()])];
  const ueByTemplate = await getEquivalenteByTemplate(templateIds);

  const cant = new Map<string, number>();
  const ue = new Map<string, number>();
  for (const line of lines) {
    const dateOrder = dateByOrder.get(line.order_id[0]);
    if (!dateOrder) continue;
    const templateId = templateIdByVariant.get(line.product_id[0]);
    const factor = templateId !== undefined ? (ueByTemplate.get(templateId) ?? 0) : 0;
    const month = dateOrder.slice(0, 7);
    cant.set(month, (cant.get(month) ?? 0) + line.product_uom_qty);
    ue.set(month, (ue.get(month) ?? 0) + line.product_uom_qty * factor);
  }
  return { cant, ue };
}

/** @param yearParam año a mostrar; por defecto el año en curso. Años pasados o futuros se muestran con los 12 meses. */
export async function getVentasGerencia(yearParam?: number): Promise<VentasGerenciaResult> {
  const today = getArgentinaTodayIso();
  const currentYear = Number(today.slice(0, 4));
  const year = yearParam ?? currentYear;
  const mesesConDatos = year === currentYear ? Number(today.slice(5, 7)) : 12;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const start = `${year}-01-01`;
  const endExclusive = `${year + 1}-01-01`;

  const baseDomain: OdooDomain = [['order_id.state', '=', 'sale']];

  const [sillones, colchones, blockByMonth, reventaByMonth, objetivos, diasHabiles] = await Promise.all([
    monthlyCantidadYUE([['product_id.categ_id', 'in', SILLONES_CATEG_IDS]], start, endExclusive),
    monthlyCantidadYUE([['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID]], start, endExclusive),
    monthlyQtyByCategory([...baseDomain, ['product_id.categ_id', 'child_of', BLOCK_CATEG_ID]], start, endExclusive, 'product_uom_qty'),
    monthlyInvoicedByCategory(REVENTA_CATEG_ID, start, endExclusive),
    getObjetivosGerencia(year),
    getDiasHabiles(year),
  ]);

  return {
    year,
    months,
    mesesConDatos,
    diasTranscurridos: diasHabiles.diasTranscurridos,
    diasTotal: diasHabiles.diasTotal,
    real: {
      sillonesUE: toMonthlyArray(sillones.ue, months),
      sillonesCant: toMonthlyArray(sillones.cant, months),
      colchonesUE: toMonthlyArray(colchones.ue, months),
      colchonesCant: toMonthlyArray(colchones.cant, months),
      block: toMonthlyArray(blockByMonth, months),
      reventa: toMonthlyArray(reventaByMonth, months),
    },
    objetivo: {
      sillones: objetivos.ventas.sillones,
      colchones: objetivos.ventas.colchones,
      block: objetivos.ventas.block,
      reventa: objetivos.ventas.reventa,
    },
    objetivoTotalAnual: objetivos.totales.ventas,
  };
}
