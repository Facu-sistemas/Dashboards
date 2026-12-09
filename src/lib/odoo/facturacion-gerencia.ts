import { searchReadAll } from './client';
import { getObjetivosGerencia } from './gerencia-objetivos';
import { getDiasHabiles } from './business-calendar';
import { getArgentinaTodayIso } from './oee';
import { getEquivalenteByTemplate, getTemplateIdByVariant } from './producto-equivalente';
import { getRegiones, parseRecargoPct } from './costo-devoluciones';
import { getClientesActivosCompanies, getIgnoredCreditNoteMoveIds } from './clientes-activos';
import type { OdooDomain } from './types';

/**
 * "Facturación" (Gerencia General) — real figures come from posted customer
 * invoices (`account.move.line`, `move_type = 'out_invoice'`, `parent_state
 * = 'posted'`), bucketed by `invoice_date`. Same category ids and same
 * UE-weighting approach already confirmed live for Ventas (see
 * ventas-gerencia.ts) — the only difference is the source model (facturado,
 * not vendido) and that `account.move.line` uses `quantity` (not
 * `product_uom_qty`). `move_type`/`parent_state` are stored related fields
 * directly on `account.move.line` — no need to traverse `move_id.*`.
 *
 * Objetivo (unidades): "FACTURACION CONSENSUADO" block of the "Equipo de
 * gestión" dashboard (gerencia-objetivos.ts, facturacionUnidades). Objetivo
 * ($): that same dashboard only carries ONE total $ row ("Concensuado en
 * $") — confirmed live (2026-09-24, `spreadsheet.dashboard.share` id 74):
 * 18 rows total, no per-category $ objetivo (unlike the old Google Sheet's
 * "FACTURACION OBJETIVO $ CONSENSUADO" block, which doesn't exist in Odoo).
 * So the $ KPI breakdown by category (sillones/colchones/block/reventa/
 * flete) is real-only; only the $ TOTAL has an objetivo to compare against.
 *
 * Flete: no "Flete" product category exists in Odoo — freight is billed as
 * individual products under category "Servicio" (id 24). Confirmed live
 * which of those are actually invoiced to customers (2026, id 24): "FLETE
 * CLIENTES" and "NOTA DE CREDITO FLETE" (credit notes). "FLETE
 * PROVEEDORES"/"FLETE IMPORTACION" are supplier-side, not customer-billed,
 * and were excluded. IMPORTANT: `account.move.line.product_id` points at
 * `product.product` (the variant), NOT `product.template` — these ids are
 * the variant ids (confirmed live via `product.product` search on the
 * template ids), a different id space than the category ids above.
 *
 * Compañías: ambas ("Frontera Living S.A" y "Presupuesto") se incluyen a
 * propósito — confirmado en vivo (Agosto 2026, Colchones) que filtrar solo
 * "Frontera Living S.A" da 5.317u, muy por debajo del real (8.695u):
 * "Presupuesto" también factura producto real, a diferencia de
 * `sale.order` donde casi no se usa (ver el comentario grande de
 * clientes-activos.ts) — no extrapola esa exclusión acá.
 *
 * Notas de crédito: `out_refund` se NETEA (resta) contra `out_invoice`,
 * salvo las que `getIgnoredCreditNoteMoveIds` (clientes-activos.ts) marca
 * como "no es una devolución real" (acuerdo comercial pagado por fuera,
 * descuento comercial, publicidad) — esas no restan, mismo criterio que ya
 * usa Clientes Activos, una sola fuente de verdad. Confirmado en vivo
 * (Agosto 2026): ignorar TODAS las out_refund sobrecontaba Colchones en
 * ~150u (130u de notas de crédito posteadas ese mes); netear todas achicó
 * el desvío a ~0,2% contra el dashboard de referencia.
 */
const SILLONES_CATEG_IDS = [3, 2, 16]; // Lean, Tradicional, Deliveries
const COLCHONES_CATEG_ID = 5;
const BLOCK_CATEG_ID = 26;
const REVENTA_CATEG_ID = 11;
// Criterio de la pestaña "Facturación ($)", igual al filtro con el que Administración cruza los datos: además suma
// accesorios y resta bonificaciones, incluidas las N/C por acuerdo comercial (la pestaña Facturación original no las toma).
const SILLONES_PESOS_EXTRA_IDS = [4, 46]; // Sillon / Accesorio, Sillon/Bonificacion
const COLCHONES_BONIFICACION_ID = 45; // Colchones/bonificacion
const SILLONES_PESOS_DOMAIN: OdooDomain = [['product_id.categ_id', 'in', [...SILLONES_CATEG_IDS, ...SILLONES_PESOS_EXTRA_IDS]]];
const COLCHONES_PESOS_DOMAIN: OdooDomain = ['|', ['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID], ['product_id.categ_id', '=', COLCHONES_BONIFICACION_ID]];
const TOTAL_PESOS_ADM_DOMAIN: OdooDomain = [
  '&',
  '|',
  ['product_id.categ_id.parent_id.name', 'in', ['Colchones', 'Sillon', 'Reventa', 'Materia Prima']],
  ['product_id.categ_id', 'in', [45, 46, BLOCK_CATEG_ID, 13, 24]], // bonificaciones, Block, Scrap, Servicio
  ['product_id.name', 'not in', ['CHEQUES RECHAZADOS', 'INTERESES A CLIENTES']],
];
// Las bonificaciones (N/C) van sin recargo: se restan por su monto, como en el desglose de Administración.
const SILLONES_RECARGO_DOMAIN: OdooDomain = [['product_id.categ_id', 'in', [...SILLONES_CATEG_IDS, 4]]];
const COLCHONES_RECARGO_DOMAIN: OdooDomain = [['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID]];
const FLETE_PRODUCT_VARIANT_IDS = [18380, 18324]; // FLETE CLIENTES, NOTA DE CREDITO FLETE

const POSTED_CUSTOMER_INVOICE_OR_REFUND: OdooDomain = [
  ['move_type', 'in', ['out_invoice', 'out_refund']],
  ['parent_state', '=', 'posted'],
];

export interface FacturacionGerenciaResult {
  year: number;
  /** 12 "YYYY-MM" keys, Ene..Dic of `year`. */
  months: string[];
  mesesConDatos: number;
  diasTranscurridos: number[];
  diasTotal: number[];
  real: {
    sillonesUE: number[];
    sillonesCant: number[];
    colchonesUE: number[];
    colchonesCant: number[];
    block: number[];
    sillonesPesos: number[];
    colchonesPesos: number[];
    blockPesos: number[];
    reventaPesos: number[];
    fletePesos: number[];
    totalPesos: number[];
    /**
     * Los mismos $ por categoría pero SIN el recargo de flete que Odoo mete dentro del precio de cada producto
     * (campos del pedido `surcharge_price_unit` − `price_unit_discount`, × cantidad facturada). Los usa la pestaña "Facturación ($)".
     */
    sillonesPesosSinRecargo: number[];
    colchonesPesosSinRecargo: number[];
    blockPesosSinRecargo: number[];
    reventaPesosSinRecargo: number[];
    /** Unidades facturadas con el criterio de Administración (suma accesorios, resta bonificaciones, todas las N/C restan). Sillones en unidades equivalentes (UE). */
    unidadesAdm: { sillonesUE: number[]; sillonesFisicas: number[]; colchones: number[]; block: number[]; reventa: number[] };
    /** Total facturado con el criterio de Administración: categorías + Scrap/Materia Prima/Servicio (sin cheques rechazados ni intereses), todas las N/C restan. */
    totalPesosAdm: number[];
    /** Recargo de flete incluido en lo facturado (cuatro categorías + flete de «otros»), por mes. */
    recargoFacturadoPesos: number[];
  };
  objetivo: {
    sillones: number[];
    colchones: number[];
    block: number[];
    totalPesos: number[];
    /** Objetivo $ por categoría: hoja "Facturacion($)" del tablero de Odoo (Reventa, de VENTAS CONSENSUADO). */
    sillonesPesos: number[];
    colchonesPesos: number[];
    blockPesos: number[];
    reventaPesos: number[];
  };
  /** Columna "Total" de la planilla de objetivos — el consensuado del año completo, tal cual está cargado en Odoo. */
  objetivoTotalAnual: { sillones: number; colchones: number; block: number; totalPesos: number; sillonesPesos: number; colchonesPesos: number; blockPesos: number; reventaPesos: number };
}

type InvoiceLine = { invoice_date: string; quantity: number; price_subtotal: number; move_type: string; move_id: [number, string] };

/** `sign(line)` = -1 para notas de crédito reales (netean), +1 para facturas y para notas de crédito "no reales" (no netean, ver el comentario grande de arriba). */
function signOf(line: InvoiceLine, ignoredMoveIds: Set<number>): number {
  if (line.move_type !== 'out_refund') return 1;
  return ignoredMoveIds.has(line.move_id[0]) ? 0 : -1;
}

async function monthlyByCategory(
  domain: OdooDomain,
  start: string,
  endExclusive: string,
  ignoredMoveIds: Set<number>,
  valueOf: (l: InvoiceLine) => number
): Promise<Map<string, number>> {
  const lines = await searchReadAll<InvoiceLine>({
    model: 'account.move.line',
    domain: [...POSTED_CUSTOMER_INVOICE_OR_REFUND, ...domain, ['invoice_date', '>=', start], ['invoice_date', '<', endExclusive]],
    fields: ['invoice_date', 'quantity', 'price_subtotal', 'move_type', 'move_id'],
  });
  const byMonth = new Map<string, number>();
  for (const line of lines) {
    const sign = signOf(line, ignoredMoveIds);
    if (sign === 0) continue;
    const month = line.invoice_date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + sign * valueOf(line));
  }
  return byMonth;
}

type RecargoLine = { invoice_date: string; price_subtotal: number; move_type: string; move_id: [number, string]; partner_id: [number, string] | false };

/**
 * Recargo de flete (en $) que va dentro de lo facturado, por mes: criterio de Administración (Estado de Resultado):
 * neto = facturado ÷ (1 + % de la región del cliente) y recargo = facturado − neto. El % sale del nombre de la región
 * del cliente ("COSTA BS AS - 12,5%"); sin región o sin % no hay recargo. Las notas de crédito restan.
 * Comprobado contra su desglose de octubre 2026: coincide al peso en 11 de 15 subcategorías (el resto, por el redondeo del % de región).
 */
async function monthlyRecargoByCategory(domain: OdooDomain, start: string, endExclusive: string, ignoredMoveIds: Set<number>): Promise<Map<string, number>> {
  const lines = await searchReadAll<RecargoLine>({
    model: 'account.move.line',
    domain: [...POSTED_CUSTOMER_INVOICE_OR_REFUND, ...domain, ['invoice_date', '>=', start], ['invoice_date', '<', endExclusive]],
    fields: ['invoice_date', 'price_subtotal', 'move_type', 'move_id', 'partner_id'],
  });
  const regiones = await getRegiones(lines.flatMap((l) => (l.partner_id ? [l.partner_id[0]] : [])));
  const byMonth = new Map<string, number>();
  for (const line of lines) {
    const sign = signOf(line as unknown as InvoiceLine, ignoredMoveIds);
    if (sign === 0 || !line.partner_id) continue;
    const pct = parseRecargoPct(regiones.get(line.partner_id[0])) ?? 0;
    if (pct <= 0) continue;
    const recargo = line.price_subtotal - line.price_subtotal / (1 + pct / 100);
    const month = line.invoice_date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + sign * recargo);
  }
  return byMonth;
}

function toMonthlyArray(byMonth: Map<string, number>, months: string[]): number[] {
  return months.map((m) => byMonth.get(m) ?? 0);
}

type SillonInvoiceLine = { invoice_date: string; product_id: [number, string]; quantity: number; move_type: string; move_id: [number, string] };

/** Cantidad y Unidad Equivalente facturadas por mes, en una sola pasada — mismo criterio que monthlyCantidadYUE en ventas-gerencia.ts, neteando notas de crédito reales. */
async function monthlyCantidadYUEFacturado(
  domain: OdooDomain,
  start: string,
  endExclusive: string,
  ignoredMoveIds: Set<number>
): Promise<{ cant: Map<string, number>; ue: Map<string, number> }> {
  const lines = await searchReadAll<SillonInvoiceLine>({
    model: 'account.move.line',
    domain: [...POSTED_CUSTOMER_INVOICE_OR_REFUND, ...domain, ['invoice_date', '>=', start], ['invoice_date', '<', endExclusive]],
    fields: ['invoice_date', 'product_id', 'quantity', 'move_type', 'move_id'],
  });
  if (lines.length === 0) return { cant: new Map(), ue: new Map() };

  const variantIds = [...new Set(lines.map((l) => l.product_id[0]))];
  const templateIdByVariant = await getTemplateIdByVariant(variantIds);
  const templateIds = [...new Set([...templateIdByVariant.values()])];
  const ueByTemplate = await getEquivalenteByTemplate(templateIds);

  const cant = new Map<string, number>();
  const ue = new Map<string, number>();
  for (const line of lines) {
    const sign = signOf(line as unknown as InvoiceLine, ignoredMoveIds);
    if (sign === 0) continue;
    const templateId = templateIdByVariant.get(line.product_id[0]);
    const factor = templateId !== undefined ? (ueByTemplate.get(templateId) ?? 0) : 0;
    const month = line.invoice_date.slice(0, 7);
    cant.set(month, (cant.get(month) ?? 0) + sign * line.quantity);
    ue.set(month, (ue.get(month) ?? 0) + sign * line.quantity * factor);
  }
  return { cant, ue };
}

/** Facturación total ($, sin IVA, neta de notas de crédito reales) por mes de un año — mismo criterio que `real.totalPesos` de Gerencia. */
export async function getFacturacionTotalPesosMensual(year: number): Promise<number[]> {
  const start = `${year}-01-01`;
  const companies = await getClientesActivosCompanies();
  const ignoredMoveIds = new Set(
    await getIgnoredCreditNoteMoveIds(
      companies.map((c) => c.id),
      start
    )
  );
  const byMonth = await monthlyByCategory([], start, `${year + 1}-01-01`, ignoredMoveIds, (l) => l.price_subtotal);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  return toMonthlyArray(byMonth, months);
}

/** @param yearParam año a mostrar; por defecto el año en curso. Años pasados o futuros se muestran con los 12 meses. */
export async function getFacturacionGerencia(yearParam?: number): Promise<FacturacionGerenciaResult> {
  const today = getArgentinaTodayIso();
  const currentYear = Number(today.slice(0, 4));
  const year = yearParam ?? currentYear;
  const mesesConDatos = year === currentYear ? Number(today.slice(5, 7)) : 12;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const start = `${year}-01-01`;
  const endExclusive = `${year + 1}-01-01`;

  const companies = await getClientesActivosCompanies();
  const ignoredMoveIdsList = await getIgnoredCreditNoteMoveIds(
    companies.map((c) => c.id),
    start
  );
  const ignoredMoveIds = new Set(ignoredMoveIdsList);

  const sinIgnorar = new Set<number>(); // Facturación ($): todas las N/C restan
  const [
    sillones,
    colchones,
    blockByMonth,
    sillonesPesosByMonth,
    colchonesPesosByMonth,
    blockPesosByMonth,
    reventaPesosByMonth,
    fletePesosByMonth,
    totalPesosByMonth,
    recSillones,
    recColchones,
    recBlock,
    recReventa,
    sillonesAdmByMonth,
    colchonesAdmByMonth,
    blockAdmByMonth,
    reventaAdmByMonth,
    totalAdmByMonth,
    fleteOtrosByMonth,
    sillonesUnidadesAdm,
    colchonesUnidadesAdm,
    blockUnidadesAdm,
    reventaUnidadesAdm,
    objetivos,
    diasHabiles,
  ] = await Promise.all([
    monthlyCantidadYUEFacturado([['product_id.categ_id', 'in', SILLONES_CATEG_IDS]], start, endExclusive, ignoredMoveIds),
    monthlyCantidadYUEFacturado([['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID]], start, endExclusive, ignoredMoveIds),
    monthlyByCategory([['product_id.categ_id', 'child_of', BLOCK_CATEG_ID]], start, endExclusive, ignoredMoveIds, (l) => l.quantity),
    monthlyByCategory([['product_id.categ_id', 'in', SILLONES_CATEG_IDS]], start, endExclusive, ignoredMoveIds, (l) => l.price_subtotal),
    monthlyByCategory([['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID]], start, endExclusive, ignoredMoveIds, (l) => l.price_subtotal),
    monthlyByCategory([['product_id.categ_id', 'child_of', BLOCK_CATEG_ID]], start, endExclusive, ignoredMoveIds, (l) => l.price_subtotal),
    monthlyByCategory([['product_id.categ_id', 'child_of', REVENTA_CATEG_ID]], start, endExclusive, ignoredMoveIds, (l) => l.price_subtotal),
    monthlyByCategory([['product_id', 'in', FLETE_PRODUCT_VARIANT_IDS]], start, endExclusive, ignoredMoveIds, (l) => l.price_subtotal),
    monthlyByCategory([], start, endExclusive, ignoredMoveIds, (l) => l.price_subtotal),
    monthlyRecargoByCategory(SILLONES_RECARGO_DOMAIN, start, endExclusive, sinIgnorar),
    monthlyRecargoByCategory(COLCHONES_RECARGO_DOMAIN, start, endExclusive, sinIgnorar),
    Promise.resolve(new Map<string, number>()), // Block: Administración no le descuenta recargo
    monthlyRecargoByCategory([['product_id.categ_id', 'child_of', REVENTA_CATEG_ID]], start, endExclusive, sinIgnorar),
    monthlyByCategory(SILLONES_PESOS_DOMAIN, start, endExclusive, sinIgnorar, (l) => l.price_subtotal),
    monthlyByCategory(COLCHONES_PESOS_DOMAIN, start, endExclusive, sinIgnorar, (l) => l.price_subtotal),
    monthlyByCategory([['product_id.categ_id', 'child_of', BLOCK_CATEG_ID]], start, endExclusive, sinIgnorar, (l) => l.price_subtotal),
    monthlyByCategory([['product_id.categ_id', 'child_of', REVENTA_CATEG_ID]], start, endExclusive, sinIgnorar, (l) => l.price_subtotal),
    monthlyByCategory(TOTAL_PESOS_ADM_DOMAIN, start, endExclusive, sinIgnorar, (l) => l.price_subtotal),
    monthlyByCategory([['product_id', 'in', FLETE_PRODUCT_VARIANT_IDS]], start, endExclusive, sinIgnorar, (l) => l.price_subtotal),
    monthlyCantidadYUEFacturado(SILLONES_PESOS_DOMAIN, start, endExclusive, sinIgnorar),
    monthlyByCategory(COLCHONES_PESOS_DOMAIN, start, endExclusive, sinIgnorar, (l) => l.quantity),
    monthlyByCategory([['product_id.categ_id', 'child_of', BLOCK_CATEG_ID]], start, endExclusive, sinIgnorar, (l) => l.quantity),
    monthlyByCategory([['product_id.categ_id', 'child_of', REVENTA_CATEG_ID]], start, endExclusive, sinIgnorar, (l) => l.quantity),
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
      sillonesPesos: toMonthlyArray(sillonesPesosByMonth, months),
      colchonesPesos: toMonthlyArray(colchonesPesosByMonth, months),
      blockPesos: toMonthlyArray(blockPesosByMonth, months),
      reventaPesos: toMonthlyArray(reventaPesosByMonth, months),
      fletePesos: toMonthlyArray(fletePesosByMonth, months),
      totalPesos: toMonthlyArray(totalPesosByMonth, months),
      sillonesPesosSinRecargo: months.map((m) => (sillonesAdmByMonth.get(m) ?? 0) - (recSillones.get(m) ?? 0)),
      colchonesPesosSinRecargo: months.map((m) => (colchonesAdmByMonth.get(m) ?? 0) - (recColchones.get(m) ?? 0)),
      blockPesosSinRecargo: months.map((m) => (blockAdmByMonth.get(m) ?? 0) - (recBlock.get(m) ?? 0)),
      reventaPesosSinRecargo: months.map((m) => (reventaAdmByMonth.get(m) ?? 0) - (recReventa.get(m) ?? 0)),
      unidadesAdm: {
        sillonesUE: toMonthlyArray(sillonesUnidadesAdm.ue, months),
        sillonesFisicas: toMonthlyArray(sillonesUnidadesAdm.cant, months),
        colchones: toMonthlyArray(colchonesUnidadesAdm, months),
        block: toMonthlyArray(blockUnidadesAdm, months),
        reventa: toMonthlyArray(reventaUnidadesAdm, months),
      },
      totalPesosAdm: toMonthlyArray(totalAdmByMonth, months),
      recargoFacturadoPesos: months.map((m) => (recSillones.get(m) ?? 0) + (recColchones.get(m) ?? 0) + (recBlock.get(m) ?? 0) + (recReventa.get(m) ?? 0) + (fleteOtrosByMonth.get(m) ?? 0)),
    },
    objetivo: {
      sillones: objetivos.facturacionUnidades.sillones,
      colchones: objetivos.facturacionUnidades.colchones,
      block: objetivos.facturacionUnidades.block,
      totalPesos: objetivos.facturacionPesos.total,
      sillonesPesos: objetivos.facturacionPesos.sillones,
      colchonesPesos: objetivos.facturacionPesos.colchones,
      blockPesos: objetivos.facturacionPesos.block,
      reventaPesos: objetivos.facturacionPesos.reventa,
    },
    objetivoTotalAnual: {
      sillones: objetivos.totales.facturacionUnidades.sillones,
      colchones: objetivos.totales.facturacionUnidades.colchones,
      block: objetivos.totales.facturacionUnidades.block,
      totalPesos: objetivos.totales.facturacionPesos,
      sillonesPesos: objetivos.totales.facturacionPesosCategorias.sillones,
      colchonesPesos: objetivos.totales.facturacionPesosCategorias.colchones,
      blockPesos: objetivos.totales.facturacionPesosCategorias.block,
      reventaPesos: objetivos.totales.facturacionPesosCategorias.reventa,
    },
  };
}
