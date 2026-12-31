import { searchReadAll } from './client';
import { getObjetivosGerencia } from './gerencia-objetivos';
import { getDiasHabiles } from './business-calendar';
import { getArgentinaTodayIso } from './oee';
import { getEquivalenteByTemplate, getTemplateIdByVariant } from './producto-equivalente';
import { ticketsObjetivo, type PorCategoria } from '@/lib/equivalente-por-monto';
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
 * Reventa $ = "Reventa" (id 11, root, incluye subrubros por child_of:
 * Almohadas, Masajeador, Mesas, Poltronas, Sillones) — third-party goods.
 * Se toma de los PEDIDOS confirmados (`sale.order.line`, por fecha del
 * pedido, sin IVA), igual que sillones/colchones/block. Antes salía de las
 * facturas posteadas y el pedido recién aparecía al facturarse (días o
 * semanas después): corregido 2026-12-09 por pedido de Gerencia (pedidos de
 * mesas cargados el mismo día no figuraban).
 *
 * Ingreso $ por categoría (`real.ingresoPesos`) = Σ cantidad × «precio unitario con descuento» de la línea del pedido
 * (`price_unit_discount`; si viene en 0, el precio de lista `price_unit`), sin IVA y sin recargo de flete. Es el mismo precio
 * que usa Facturación ($) > precio unitario. Con él y las unidades se arma el ticket promedio, y el «Total equivalente» pasa a
 * calcularse por monto: ingreso $ de cada categoría ÷ ticket objetivo de un sillón (ver equivalente-por-monto.ts), así entra
 * también la reventa.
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
  real: {
    sillonesUE: number[];
    sillonesCant: number[];
    colchonesUE: number[];
    colchonesCant: number[];
    block: number[];
    reventa: number[];
    /** Unidades vendidas de reventa (para el ticket promedio). */
    reventaCant: number[];
    /** Ingreso $ por categoría: cantidad × precio unitario con descuento de la nota de venta. */
    ingresoPesos: PorCategoria<number[]>;
  };
  /** «Plan de venta equivalente Unidades» de la planilla y el real convertido con su misma fórmula. */
  equivalente: {
    real: number[];
    objetivo: number[];
    objetivoAnual: number;
    /** Aporte de cada categoría al real, mes a mes. */
    porCategoria: PorCategoria<number[]>;
  };
  objetivo: {
    sillones: number[];
    colchones: number[];
    block: number[];
    reventa: number[];
    /** Consensuado $ por categoría (hoja «Facturacion($)» de la planilla de objetivos). */
    pesos: PorCategoria<number[]>;
    /** Ticket objetivo por categoría = consensuado $ ÷ unidades del plan de venta (sillones por UE). Fijo, de la planilla. */
    ticket: PorCategoria<number[]>;
  };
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

type QtyLine = { order_id: [number, string]; product_id: [number, string]; product_uom_qty: number; price_unit: number; price_unit_discount: number };

/**
 * Cantidad (unidades crudas) y Unidad Equivalente (cantidad ×
 * `x_studio_equivalente_produccion`) por mes, en una sola pasada — la
 * pestaña tiene un toggle para ver una u otra. Sillones y colchones tienen
 * el campo cargado (confirmado en vivo 2026-09-29: 0 líneas de colchones de
 * Agosto sin valor).
 */
async function monthlyCantidadYUE(
  domain: OdooDomain,
  start: string,
  endExclusive: string,
  conUE = true,
): Promise<{ cant: Map<string, number>; ue: Map<string, number>; pesos: Map<string, number> }> {
  const lines = await searchReadAll<QtyLine>({
    model: 'sale.order.line',
    domain: [['order_id.state', '=', 'sale'], ...domain, ['order_id.date_order', '>=', start], ['order_id.date_order', '<', endExclusive]],
    fields: ['order_id', 'product_id', 'product_uom_qty', 'price_unit', 'price_unit_discount'],
  });
  if (lines.length === 0) return { cant: new Map(), ue: new Map(), pesos: new Map() };

  const orderIds = [...new Set(lines.map((l) => l.order_id[0]))];
  const orders = await searchReadAll<{ id: number; date_order: string }>({
    model: 'sale.order',
    domain: [['id', 'in', orderIds]],
    fields: ['date_order'],
  });
  const dateByOrder = new Map(orders.map((o) => [o.id, o.date_order]));

  // Solo sillones y colchones tienen unidad equivalente; block y reventa no la necesitan.
  const templateIdByVariant = conUE ? await getTemplateIdByVariant([...new Set(lines.map((l) => l.product_id[0]))]) : new Map<number, number>();
  const ueByTemplate = conUE ? await getEquivalenteByTemplate([...new Set([...templateIdByVariant.values()])]) : new Map<number, number>();

  const cant = new Map<string, number>();
  const ue = new Map<string, number>();
  const pesos = new Map<string, number>();
  for (const line of lines) {
    const dateOrder = dateByOrder.get(line.order_id[0]);
    if (!dateOrder) continue;
    const templateId = templateIdByVariant.get(line.product_id[0]);
    const factor = templateId !== undefined ? (ueByTemplate.get(templateId) ?? 0) : 0;
    const month = dateOrder.slice(0, 7);
    // Precio unitario con descuento de la nota de venta; si Odoo lo deja en 0, el de lista.
    const precio = line.price_unit_discount > 0 ? line.price_unit_discount : line.price_unit;
    cant.set(month, (cant.get(month) ?? 0) + line.product_uom_qty);
    ue.set(month, (ue.get(month) ?? 0) + line.product_uom_qty * factor);
    pesos.set(month, (pesos.get(month) ?? 0) + line.product_uom_qty * precio);
  }
  return { cant, ue, pesos };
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

  const [sillones, colchones, block, reventa, reventaByMonth, objetivos, diasHabiles] = await Promise.all([
    monthlyCantidadYUE([['product_id.categ_id', 'in', SILLONES_CATEG_IDS]], start, endExclusive),
    monthlyCantidadYUE([['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID]], start, endExclusive),
    monthlyCantidadYUE([['product_id.categ_id', 'child_of', BLOCK_CATEG_ID]], start, endExclusive, false),
    monthlyCantidadYUE([['product_id.categ_id', 'child_of', REVENTA_CATEG_ID]], start, endExclusive, false),
    monthlyQtyByCategory([...baseDomain, ['product_id.categ_id', 'child_of', REVENTA_CATEG_ID]], start, endExclusive, 'price_subtotal'),
    getObjetivosGerencia(year),
    getDiasHabiles(year),
  ]);
  const pesosObjetivo: PorCategoria<number[]> = {
    sillones: objetivos.facturacionPesos.sillones,
    colchones: objetivos.facturacionPesos.colchones,
    block: objetivos.facturacionPesos.block,
    reventa: objetivos.facturacionPesos.reventa,
  };
  // Unidades del plan de venta de la planilla (sillones en UE): con el consensuado $ dan el ticket objetivo.
  const planVenta: PorCategoria<number[]> = {
    sillones: objetivos.ventas.sillones,
    colchones: objetivos.ventas.colchones,
    block: objetivos.ventas.block,
    reventa: objetivos.ventas.reventaCant,
  };

  const realUnidades: PorCategoria<number[]> = {
    sillones: toMonthlyArray(sillones.ue, months),
    colchones: toMonthlyArray(colchones.cant, months),
    block: toMonthlyArray(block.cant, months),
    reventa: toMonthlyArray(reventa.cant, months),
  };
  const nada = { sillones: 0, colchones: 0, block: 0, reventa: 0 };
  /** Real equivalente de un mes con la fórmula de Odoo; `solo` deja una sola categoría (para el desglose). */
  const equivalenteReal = (i: number, solo?: keyof typeof nada) => {
    const cant = { sillones: realUnidades.sillones[i] ?? 0, colchones: realUnidades.colchones[i] ?? 0, block: realUnidades.block[i] ?? 0, reventa: realUnidades.reventa[i] ?? 0 };
    return objetivos.planEquivalente.convertir(i, solo ? { ...nada, [solo]: cant[solo] } : cant) ?? 0;
  };
  const porMes = (solo?: keyof typeof nada) => months.map((_, i) => equivalenteReal(i, solo));

  return {
    equivalente: {
      real: porMes(),
      objetivo: objetivos.planEquivalente.mensual,
      objetivoAnual: objetivos.planEquivalente.total,
      porCategoria: { sillones: porMes('sillones'), colchones: porMes('colchones'), block: porMes('block'), reventa: porMes('reventa') },
    },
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
      block: toMonthlyArray(block.cant, months),
      reventa: toMonthlyArray(reventaByMonth, months),
      reventaCant: toMonthlyArray(reventa.cant, months),
      ingresoPesos: {
        sillones: toMonthlyArray(sillones.pesos, months),
        colchones: toMonthlyArray(colchones.pesos, months),
        block: toMonthlyArray(block.pesos, months),
        reventa: toMonthlyArray(reventa.pesos, months),
      },
    },
    objetivo: {
      sillones: objetivos.ventas.sillones,
      colchones: objetivos.ventas.colchones,
      block: objetivos.ventas.block,
      reventa: objetivos.ventas.reventa,
      pesos: pesosObjetivo,
      ticket: {
        sillones: ticketsObjetivo(pesosObjetivo.sillones, planVenta.sillones),
        colchones: ticketsObjetivo(pesosObjetivo.colchones, planVenta.colchones),
        block: ticketsObjetivo(pesosObjetivo.block, planVenta.block),
        reventa: ticketsObjetivo(pesosObjetivo.reventa, planVenta.reventa),
      },
    },
    objetivoTotalAnual: objetivos.totales.ventas,
  };
}
