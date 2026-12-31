import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { getObjetivosGerencia } from './gerencia-objetivos';
import { getDiasHabiles } from './business-calendar';
import { getArgentinaTodayIso } from './oee';
import { getEquivalenteByTemplate } from './producto-equivalente';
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
 * ($): hoja "Facturacion($)" del mismo tablero, por categoría (sillones,
 * colchones, block, reventa) y el total, que es su suma. El flete no tiene
 * objetivo.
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
// Las bonificaciones (N/C) van sin recargo: se restan por su monto, como en el desglose de Administración.
const FLETE_PRODUCT_VARIANT_IDS = [18380, 18324]; // FLETE CLIENTES, NOTA DE CREDITO FLETE

const POSTED_CUSTOMER_INVOICE_OR_REFUND: OdooDomain = [
  ['move_type', 'in', ['out_invoice', 'out_refund']],
  ['parent_state', '=', 'posted'],
];

export type CategoriaPesos = 'sillones' | 'colchones' | 'block' | 'reventa';
/** Acumulados mensuales (índice 0-11) de una categoría con el criterio de Administración, todos desde las MISMAS líneas de factura. */
export interface CategoriaAdm {
  /** Sillones en unidades equivalentes (UE); el resto, cantidad facturada. */
  unidades: number[];
  /** Facturado sin IVA (con el recargo de flete adentro). */
  facturado: number[];
  /** Facturado menos el recargo de flete. */
  neto: number[];
  /** Σ precio de lista × cantidad de los renglones facturados que tienen pedido (Sillones y Colchones), y las unidades de esos mismos renglones. */
  listaImporte: number[];
  listaUnidades: number[];
}
/** Una fila del detalle por cliente (un cliente en un mes) de una categoría. */
export interface DetalleClienteFila {
  mes: number;
  clienteId: number;
  cliente: string;
  region: string | null;
  unidades: number;
  facturado: number;
  neto: number;
  listaImporte: number;
  listaUnidades: number;
}
export interface FacturacionPesosDetalle {
  year: number;
  categorias: Record<CategoriaPesos, DetalleClienteFila[]>;
}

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
    /** Por categoría, con el criterio de Administración (alimenta la tabla de unidades y precios de la pestaña Facturación ($)). */
    categoriasAdm: Record<CategoriaPesos, CategoriaAdm>;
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
    /** Objetivo $ por categoría: hoja "Facturacion($)" del tablero de Odoo. */
    sillonesPesos: number[];
    colchonesPesos: number[];
    blockPesos: number[];
    reventaPesos: number[];
    /** Unidades del plan de venta (VENTAS CONSENSUADO) por categoría: con los $ de arriba dan el ticket objetivo. */
    planVenta: Record<CategoriaPesos, number[]>;
  };
  /** Fila «Facturación equivalente Unidades» de la planilla y el real con su fórmula. null si la fila todavía no está cargada. */
  equivalente: { real: number[]; objetivo: number[]; objetivoAnual: number; porCategoria: Record<CategoriaPesos, number[]> } | null;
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

function toMonthlyArray(byMonth: Map<string, number>, months: string[]): number[] {
  return months.map((m) => byMonth.get(m) ?? 0);
}

type LineaAnio = {
  invoice_date: string;
  quantity: number;
  price_subtotal: number;
  move_type: string;
  move_id: [number, string];
  partner_id: [number, string] | false;
  product_id: [number, string] | false;
  sale_line_ids: number[];
};
type MesMapa = Map<string, number>;
const suma = (m: MesMapa, mes: string, v: number) => m.set(mes, (m.get(mes) ?? 0) + v);

/**
 * Lee UNA vez las líneas de factura del año (más el producto/categoría de cada una y la región de cada cliente) y arma en
 * memoria todos los acumulados mensuales que usan las pestañas Facturación y Facturación ($). Cada acumulado aplica el
 * mismo filtro de categorías que antes tenía su propia consulta a Odoo (`child_of`, listas de ids, nombre de la categoría
 * padre), con el mismo signo de las notas de crédito.
 */
async function agregarLineasDelAnio(start: string, endExclusive: string, ignoredMoveIds: Set<number>) {
  const lineas = await searchReadAll<LineaAnio>({
    model: 'account.move.line',
    // Solo líneas con producto: las de impuestos y cuentas por cobrar (casi la mitad de las filas) no suman a ningún acumulado.
    domain: [...POSTED_CUSTOMER_INVOICE_OR_REFUND, ['product_id', '!=', false], ['invoice_date', '>=', start], ['invoice_date', '<', endExclusive]],
    fields: ['invoice_date', 'quantity', 'price_subtotal', 'move_type', 'move_id', 'partner_id', 'product_id', 'sale_line_ids'],
  });

  const productIds = [...new Set(lineas.flatMap((l) => (l.product_id ? [l.product_id[0]] : [])))];
  const partnerIds = lineas.flatMap((l) => (l.partner_id ? [l.partner_id[0]] : []));
  type Prod = { id: number; name: string; categ_id: [number, string] | false; product_tmpl_id: [number, string] };
  const productos = new Map<number, Prod>();
  const CHUNK = 1000;
  const [categorias, regiones] = await Promise.all([
    searchReadAll<{ id: number; name: string; parent_id: [number, string] | false }>({ model: 'product.category', domain: [], fields: ['name', 'parent_id'] }),
    getRegiones(partnerIds),
    (async () => {
      for (let i = 0; i < productIds.length; i += CHUNK) {
        const rows = await searchReadAll<Prod>({ model: 'product.product', domain: [['id', 'in', productIds.slice(i, i + CHUNK)]], fields: ['name', 'categ_id', 'product_tmpl_id'], context: { active_test: false } });
        for (const r of rows) productos.set(r.id, r);
      }
    })(),
  ]);
  const catPorId = new Map(categorias.map((c) => [c.id, c]));
  /** `child_of`: la propia categoría o cualquiera de sus descendientes. */
  const bajo = (catId: number, raiz: number): boolean => {
    for (let id: number | undefined = catId, n = 0; id !== undefined && n < 20; n++) {
      if (id === raiz) return true;
      const padre: [number, string] | false | undefined = catPorId.get(id)?.parent_id;
      id = padre ? padre[0] : undefined;
    }
    return false;
  };
  const nombrePadre = (catId: number) => {
    const padre = catPorId.get(catId)?.parent_id;
    return padre ? catPorId.get(padre[0])?.name : undefined;
  };

  const sillonIds = new Set(SILLONES_CATEG_IDS);
  const ueByTemplate = await getEquivalenteByTemplate(
    [...new Set([...productos.values()].filter((p) => p.categ_id && (sillonIds.has(p.categ_id[0]) || SILLONES_PESOS_EXTRA_IDS.includes(p.categ_id[0]) || bajo(p.categ_id[0], COLCHONES_CATEG_ID))).map((p) => p.product_tmpl_id[0]))]
  );

  // Precio de lista (price_unit de la línea del pedido) de los renglones facturados de Sillones y Colchones que tienen UN pedido.
  const enSillonesAdm = (cat: number) => sillonIds.has(cat) || SILLONES_PESOS_EXTRA_IDS.includes(cat);
  const saleLineIds = [
    ...new Set(
      lineas.flatMap((l) => {
        const pr = l.product_id ? productos.get(l.product_id[0]) : undefined;
        const cat = pr?.categ_id ? pr.categ_id[0] : -1;
        const aplica = pr && l.sale_line_ids.length === 1 && ((enSillonesAdm(cat) && (ueByTemplate.get(pr.product_tmpl_id[0]) ?? 0) > 0) || bajo(cat, COLCHONES_CATEG_ID));
        return aplica ? [l.sale_line_ids[0]!] : [];
      })
    ),
  ];
  const precioLista = new Map<number, number>();
  for (let i = 0; i < saleLineIds.length; i += CHUNK) {
    const rows = await searchReadAll<{ id: number; price_unit: number }>({ model: 'sale.order.line', domain: [['id', 'in', saleLineIds.slice(i, i + CHUNK)]], fields: ['price_unit'] });
    for (const r of rows) precioLista.set(r.id, r.price_unit);
  }
  const vacio = (): CategoriaAdm => ({ unidades: Array(12).fill(0), facturado: Array(12).fill(0), neto: Array(12).fill(0), listaImporte: Array(12).fill(0), listaUnidades: Array(12).fill(0) });
  const categoriasAdm: Record<CategoriaPesos, CategoriaAdm> = { sillones: vacio(), colchones: vacio(), block: vacio(), reventa: vacio() };
  const detalle = new Map<string, DetalleClienteFila & { cat: CategoriaPesos }>();
  const acumular = (cat: CategoriaPesos, mi: number, l: LineaAnio, v: { unidades: number; facturado: number; neto: number; listaImporte: number; listaUnidades: number }) => {
    const c = categoriasAdm[cat];
    c.unidades[mi]! += v.unidades;
    c.facturado[mi]! += v.facturado;
    c.neto[mi]! += v.neto;
    c.listaImporte[mi]! += v.listaImporte;
    c.listaUnidades[mi]! += v.listaUnidades;
    const pid = l.partner_id ? l.partner_id[0] : 0;
    const clave = `${cat}|${mi}|${pid}`;
    const fila = detalle.get(clave) ?? { cat, mes: mi, clienteId: pid, cliente: l.partner_id ? l.partner_id[1] : 'Sin cliente', region: l.partner_id ? (regiones.get(l.partner_id[0]) ?? null) : null, unidades: 0, facturado: 0, neto: 0, listaImporte: 0, listaUnidades: 0 };
    fila.unidades += v.unidades;
    fila.facturado += v.facturado;
    fila.neto += v.neto;
    fila.listaImporte += v.listaImporte;
    fila.listaUnidades += v.listaUnidades;
    detalle.set(clave, fila);
  };

  const sillones = { cant: new Map() as MesMapa, ue: new Map() as MesMapa };
  const colchones = { cant: new Map() as MesMapa, ue: new Map() as MesMapa };
  const blockByMonth: MesMapa = new Map();
  const sillonesPesosByMonth: MesMapa = new Map();
  const colchonesPesosByMonth: MesMapa = new Map();
  const blockPesosByMonth: MesMapa = new Map();
  const reventaPesosByMonth: MesMapa = new Map();
  const fletePesosByMonth: MesMapa = new Map();
  const totalPesosByMonth: MesMapa = new Map();
  const recSillones: MesMapa = new Map();
  const recColchones: MesMapa = new Map();
  const recBlock: MesMapa = new Map(); // Block: Administración no le descuenta recargo
  const recReventa: MesMapa = new Map();
  const sillonesAdmByMonth: MesMapa = new Map();
  const colchonesAdmByMonth: MesMapa = new Map();
  const blockAdmByMonth: MesMapa = new Map();
  const reventaAdmByMonth: MesMapa = new Map();
  const totalAdmByMonth: MesMapa = new Map();
  const fleteOtrosByMonth: MesMapa = new Map();
  const sillonesUnidadesAdm = { cant: new Map() as MesMapa, ue: new Map() as MesMapa };
  const colchonesUnidadesAdm: MesMapa = new Map();
  const blockUnidadesAdm: MesMapa = new Map();
  const reventaUnidadesAdm: MesMapa = new Map();

  for (const l of lineas) {
    const mes = l.invoice_date.slice(0, 7);
    const signo = signOf(l, ignoredMoveIds); // criterio original: las N/C «no reales» no netean
    const signoAdm = l.move_type === 'out_refund' ? -1 : 1; // criterio Administración: todas las N/C restan
    if (signo !== 0) suma(totalPesosByMonth, mes, signo * l.price_subtotal);
    const prod = l.product_id ? productos.get(l.product_id[0]) : undefined;
    if (!prod) continue;
    const cat = prod.categ_id ? prod.categ_id[0] : -1;
    const factor = ueByTemplate.get(prod.product_tmpl_id[0]) ?? 0;
    const esColchon = bajo(cat, COLCHONES_CATEG_ID);
    const esBlock = bajo(cat, BLOCK_CATEG_ID);
    const esReventa = bajo(cat, REVENTA_CATEG_ID);
    const esFlete = FLETE_PRODUCT_VARIANT_IDS.includes(prod.id);

    // — criterio original (Facturación): N/C «no reales» no netean —
    if (signo !== 0) {
      if (sillonIds.has(cat)) {
        suma(sillones.cant, mes, signo * l.quantity);
        suma(sillones.ue, mes, signo * l.quantity * factor);
        suma(sillonesPesosByMonth, mes, signo * l.price_subtotal);
      }
      if (esColchon) {
        suma(colchones.cant, mes, signo * l.quantity);
        suma(colchones.ue, mes, signo * l.quantity * factor);
        suma(colchonesPesosByMonth, mes, signo * l.price_subtotal);
      }
      if (esBlock) {
        suma(blockByMonth, mes, signo * l.quantity);
        suma(blockPesosByMonth, mes, signo * l.price_subtotal);
      }
      if (esReventa) suma(reventaPesosByMonth, mes, signo * l.price_subtotal);
      if (esFlete) suma(fletePesosByMonth, mes, signo * l.price_subtotal);
    }

    // — criterio Administración (Facturación $) —
    const pct = l.partner_id ? (parseRecargoPct(regiones.get(l.partner_id[0])) ?? 0) : 0;
    const recargo = pct > 0 ? l.price_subtotal - l.price_subtotal / (1 + pct / 100) : 0;
    if (sillonIds.has(cat) || cat === 4) suma(recSillones, mes, signoAdm * recargo); // Accesorio lleva recargo; las bonificaciones no
    if (esColchon) suma(recColchones, mes, signoAdm * recargo);
    if (esReventa) suma(recReventa, mes, signoAdm * recargo);
    if (sillonIds.has(cat) || SILLONES_PESOS_EXTRA_IDS.includes(cat)) {
      suma(sillonesAdmByMonth, mes, signoAdm * l.price_subtotal);
      suma(sillonesUnidadesAdm.cant, mes, signoAdm * l.quantity);
      suma(sillonesUnidadesAdm.ue, mes, signoAdm * l.quantity * factor);
    }
    if (esColchon || cat === COLCHONES_BONIFICACION_ID) {
      suma(colchonesAdmByMonth, mes, signoAdm * l.price_subtotal);
      suma(colchonesUnidadesAdm, mes, signoAdm * l.quantity);
    }
    if (esBlock) {
      suma(blockAdmByMonth, mes, signoAdm * l.price_subtotal);
      suma(blockUnidadesAdm, mes, signoAdm * l.quantity);
    }
    if (esReventa) {
      suma(reventaAdmByMonth, mes, signoAdm * l.price_subtotal);
      suma(reventaUnidadesAdm, mes, signoAdm * l.quantity);
    }
    {
      const mi = Number(mes.slice(5, 7)) - 1;
      const recAplica = (sillonIds.has(cat) || cat === 4 || esColchon || esReventa) ? recargo : 0;
      const fact = signoAdm * l.price_subtotal;
      const neto = fact - signoAdm * recAplica;
      const pl = l.sale_line_ids.length === 1 ? precioLista.get(l.sale_line_ids[0]!) : undefined;
      const sillon = enSillonesAdm(cat);
      const colch = esColchon || cat === COLCHONES_BONIFICACION_ID;
      const conLista = pl !== undefined && ((sillon && factor > 0) || esColchon);
      const u = sillon ? l.quantity * factor : l.quantity;
      const base = { unidades: signoAdm * u, facturado: fact, neto, listaImporte: conLista ? signoAdm * pl! * l.quantity : 0, listaUnidades: conLista ? signoAdm * u : 0 };
      if (sillon) acumular('sillones', mi, l, base);
      if (colch) acumular('colchones', mi, l, base);
      if (esBlock) acumular('block', mi, l, base);
      if (esReventa) acumular('reventa', mi, l, base);
    }
    const padre = nombrePadre(cat);
    const enTotalAdm = (padre !== undefined && ['Colchones', 'Sillon', 'Reventa', 'Materia Prima'].includes(padre)) || [45, 46, BLOCK_CATEG_ID, 13, 24].includes(cat);
    if (enTotalAdm && !['CHEQUES RECHAZADOS', 'INTERESES A CLIENTES'].includes(prod.name)) suma(totalAdmByMonth, mes, signoAdm * l.price_subtotal);
    if (esFlete) suma(fleteOtrosByMonth, mes, signoAdm * l.price_subtotal);
  }

  return {
    categoriasAdm,
    detalle: [...detalle.values()],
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
  };
}

/** Facturación total ($, sin IVA, neta de notas de crédito reales) por mes de un año — mismo criterio que `real.totalPesos` de Gerencia. */
export async function getFacturacionTotalPesosMensual(year: number, companyIds?: number[]): Promise<number[]> {
  const start = `${year}-01-01`;
  const companies = await getClientesActivosCompanies();
  const ignoredMoveIds = new Set(
    await getIgnoredCreditNoteMoveIds(
      companies.map((c) => c.id),
      start
    )
  );
  const byMonth = await monthlyByCategory(companyIds ? [['company_id', 'in', companyIds]] : [], start, `${year + 1}-01-01`, ignoredMoveIds, (l) => l.price_subtotal);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  return toMonthlyArray(byMonth, months);
}

/** Lo mismo entre dos fechas (`desde` incluido, `hasta` excluido, 'YYYY-MM-DD'), para el filtro Desde / Hasta de Costos logísticos. */
export async function getFacturacionTotalPesosRango(desde: string, hasta: string): Promise<number> {
  const companies = await getClientesActivosCompanies();
  const ignoredMoveIds = new Set(
    await getIgnoredCreditNoteMoveIds(
      companies.map((c) => c.id),
      desde
    )
  );
  const byMonth = await monthlyByCategory([], desde, hasta, ignoredMoveIds, (l) => l.price_subtotal);
  return [...byMonth.values()].reduce((a, v) => a + v, 0);
}

/** Prefijo de la caché de este cálculo (el botón "Forzar sincronización" la descarta con `invalidateByPrefix`). */
export const CACHE_PREFIX_FACTURACION_GERENCIA = 'facturacion-gerencia:';
const CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * @param yearParam año a mostrar; por defecto el año en curso. Años pasados o futuros se muestran con los 12 meses.
 * Se guarda 10 minutos en memoria por año (y por día): leer el año completo de facturas de Odoo tarda ~15 s.
 */
export async function getFacturacionGerencia(yearParam?: number): Promise<FacturacionGerenciaResult> {
  const hoy = getArgentinaTodayIso();
  const year = yearParam ?? Number(hoy.slice(0, 4));
  return withTtlCache(`${CACHE_PREFIX_FACTURACION_GERENCIA}v3:${year}:${hoy}`, CACHE_TTL_MS, () => calcularFacturacionGerencia(year));
}

/** Lectura + clasificación de las facturas del año (cara: ~15 s en Odoo). Cacheada: la usan el resumen y el detalle por cliente. */
function agregacionDelAnio(year: number) {
  const hoy = getArgentinaTodayIso();
  return withTtlCache(`${CACHE_PREFIX_FACTURACION_GERENCIA}agg:v1:${year}:${hoy}`, CACHE_TTL_MS, async () => {
    const companies = await getClientesActivosCompanies();
    const ignoredMoveIds = new Set(
      await getIgnoredCreditNoteMoveIds(
        companies.map((c) => c.id),
        `${year}-01-01`
      )
    );
    return agregarLineasDelAnio(`${year}-01-01`, `${year + 1}-01-01`, ignoredMoveIds);
  });
}

/** Detalle por cliente de cada categoría (misma base que `real.categoriasAdm`: las filas suman exactamente el total de la categoría). */
export async function getFacturacionPesosDetalle(yearParam?: number): Promise<FacturacionPesosDetalle> {
  const year = yearParam ?? Number(getArgentinaTodayIso().slice(0, 4));
  const agg = await agregacionDelAnio(year);
  const categorias: Record<CategoriaPesos, DetalleClienteFila[]> = { sillones: [], colchones: [], block: [], reventa: [] };
  for (const { cat, ...fila } of agg.detalle) categorias[cat].push(fila);
  return { year, categorias };
}

async function calcularFacturacionGerencia(yearParam: number): Promise<FacturacionGerenciaResult> {
  const today = getArgentinaTodayIso();
  const currentYear = Number(today.slice(0, 4));
  const year = yearParam ?? currentYear;
  const mesesConDatos = year === currentYear ? Number(today.slice(5, 7)) : 12;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

  // Una sola lectura de las líneas del año y todo lo demás se clasifica en memoria (antes eran ~25 consultas casi iguales: 25–35 s).
  const [agg, objetivos, diasHabiles] = await Promise.all([agregacionDelAnio(year), getObjetivosGerencia(year), getDiasHabiles(year)]);
  const {
    categoriasAdm,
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
  } = agg;

  const filaEq = objetivos.facturacionEquivalente;
  const cantidades = {
    sillones: toMonthlyArray(sillones.ue, months),
    colchones: toMonthlyArray(colchones.cant, months),
    block: toMonthlyArray(blockByMonth, months),
    reventa: toMonthlyArray(reventaUnidadesAdm, months),
  };
  const eqReal = (solo?: CategoriaPesos) =>
    months.map((_, i) => {
      const de = (c: CategoriaPesos) => (!solo || solo === c ? (cantidades[c][i] ?? 0) : 0);
      return filaEq.convertir(i, { sillones: de('sillones'), colchones: de('colchones'), block: de('block'), reventa: de('reventa') });
    });
  const totalReal = eqReal();
  const equivalente =
    filaEq.mensual.some((v) => v > 0) && totalReal.slice(0, mesesConDatos).every((v) => v !== null)
      ? {
          real: totalReal.map((v) => v ?? 0),
          objetivo: filaEq.mensual,
          objetivoAnual: filaEq.total,
          porCategoria: {
            sillones: eqReal('sillones').map((v) => v ?? 0),
            colchones: eqReal('colchones').map((v) => v ?? 0),
            block: eqReal('block').map((v) => v ?? 0),
            reventa: eqReal('reventa').map((v) => v ?? 0),
          },
        }
      : null;

  return {
    equivalente,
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
      categoriasAdm,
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
      planVenta: { sillones: objetivos.ventas.sillones, colchones: objetivos.ventas.colchones, block: objetivos.ventas.block, reventa: objetivos.ventas.reventaCant },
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
