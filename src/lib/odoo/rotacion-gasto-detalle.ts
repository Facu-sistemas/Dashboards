import { readGroup, searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { MATERIA_PRIMA_CATEG_ID } from './raw-material-consumption';
import { inBatches, resolverEmpresas } from './rotacion-gasto';
import type { OdooDomain, OdooReadGroupResult } from './types';

/**
 * Detalle por producto para exportar a Excel (solo lectura). Cada fila lleva
 * el ID del producto y su "Nombre en pantalla" (`display_name`, leído en
 * es_AR por `client.ts`, igual que la exportación de Base de datos), para
 * poder vincular con otros archivos sin depender de coincidencias de texto.
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PARALLEL = 4;

/** Qué productos recorre cada descarga: Materia Prima (default), Reventa o 'todo' (las dos; categoría 11 de Odoo, con subcategorías). */
export type Ambito = 'mp' | 'reventa' | 'todo';
export const REVENTA_CATEG_ID = 11;
const categDe = (a: Ambito): number | number[] => (a === 'reventa' ? REVENTA_CATEG_ID : a === 'todo' ? [MATERIA_PRIMA_CATEG_ID, REVENTA_CATEG_ID] : MATERIA_PRIMA_CATEG_ID);
const domainDe = (a: Ambito): OdooDomain => [['product_id.categ_id', 'child_of', categDe(a)]];

export interface GastoLinea {
  producto: string;
  productId: number;
  nombrePantalla: string;
  refInterna: string;
  fecha: string;
  cantidad: number;
  importe: number;
  proveedor: string;
  comprobante: string;
  /** Ruta completa, ej. "Materia Prima / Bases" (`categ_id.complete_name`). */
  categoria: string;
}

export interface OcPendienteLinea {
  /** purchase.order.line.id */
  lineaId: number;
  /** purchase.order.id */
  ordenId: number;
  productId: number;
  nombrePantalla: string;
  categoria: string;
  orden: string;
  proveedor: string;
  fechaOrden: string;
  fechaPrevista: string;
  /** Cantidades en la unidad del producto (la del stock), no en la unidad de compra. */
  pedida: number;
  recibida: number;
  pendiente: number;
  precioUnitario: number;
  moneda: string;
  /** `payment_term_id` de la OC. */
  condicionPago: string;
  /** Cancelado de las facturas publicadas de la OC (moneda de la OC). Un anticipo sin factura asociada no aparece acá. */
  pagadoFacturas: number;
  /** Pagos salientes del proveedor sin imputar a ninguna factura, en la moneda de la OC; referencia por proveedor, no por OC. */
  pagosSinImputar: number;
  /** `date_done` (fecha AR) del último remito de entrada validado de la línea; vacío si no se recibió nada. */
  ultimaRecepcion: string;
  /** `scheduled_date` (fecha AR) del remito de entrada todavía abierto de la línea. */
  recepcionProgramada: string;
  remitoAbierto: string;
  unidadCompra: string;
  unidadProducto: string;
  /** Cuántas unidades del producto hay en 1 unidad de compra. */
  factorUnidad: number;
  /** `precioUnitario` expresado por unidad del producto. */
  precioUnitarioProducto: number;
}

export interface StockProductoRow {
  codigo: string;
  productId: number;
  producto: string;
  nombrePantalla: string;
  categoria: string;
  unidad: string;
  /** Un {cantidad, valor} por corte de `StockDetalleResult.cortes`. */
  cortes: { cantidad: number; valor: number }[];
}

export interface StockDetalleResult {
  /** Etiqueta de cada corte, ej. "31-dic-2025". */
  cortes: string[];
  productos: StockProductoRow[];
}

type ProductoDetalle = {
  id: number;
  name: string;
  display_name: string;
  default_code: string | false;
  uom_id: [number, string];
  categ_id: [number, string];
};

async function getProductos(soloMp: boolean, ambito: Ambito = 'mp'): Promise<Map<number, ProductoDetalle>> {
  return withTtlCache(`rotacion-gasto-detalle:productos:${soloMp}${ambito === 'mp' ? '' : ':' + ambito}`, CACHE_TTL_MS, async () => {
    const rows = await searchReadAll<ProductoDetalle>({
      model: 'product.product',
      domain: soloMp ? [['categ_id', 'child_of', categDe(ambito)]] : [],
      fields: ['name', 'display_name', 'default_code', 'uom_id', 'categ_id'],
      context: { active_test: false },
    });
    return new Map(rows.map((r) => [r.id, r]));
  });
}

type Uom = { id: number; factor: number; category_id: [number, string] };

async function getUoms(): Promise<Map<number, Uom>> {
  return withTtlCache('rotacion-gasto-detalle:uoms', CACHE_TTL_MS, async () => {
    const rows = await searchReadAll<Uom>({ model: 'uom.uom', domain: [], fields: ['factor', 'category_id'], context: { active_test: false } });
    return new Map(rows.map((r) => [r.id, r]));
  });
}

/** Una fila por línea de factura / nota de crédito de proveedor de materia prima, desde el 1/1 del año. Importe = balance (pesos, con signo). */
export async function getGastoLineas(empresaIds?: number[], ambito: Ambito = 'mp'): Promise<GastoLinea[]> {
  const { seleccion } = await resolverEmpresas(empresaIds);
  const year = Number(getArgentinaTodayIso().slice(0, 4));
  return withTtlCache(`rotacion-gasto-detalle:gasto:${year}:${seleccion.join(',')}${ambito === 'mp' ? '' : ':' + ambito}`, CACHE_TTL_MS, async () => {
    type Line = {
      product_id: [number, string];
      date: string;
      quantity: number;
      balance: number;
      product_uom_id: [number, string] | false;
      partner_id: [number, string] | false;
      move_name: string | false;
    };
    const [lines, productos, uoms] = await Promise.all([
      searchReadAll<Line>({
        model: 'account.move.line',
        domain: [
          ['move_id.move_type', 'in', ['in_invoice', 'in_refund']],
          ['parent_state', '=', 'posted'],
          ['company_id', 'in', seleccion],
          ['display_type', '=', 'product'],
          ...domainDe(ambito),
          ['date', '>=', `${year}-01-01`],
        ],
        fields: ['product_id', 'date', 'quantity', 'balance', 'product_uom_id', 'partner_id', 'move_name'],
        order: 'date asc, id asc',
      }),
      getProductos(true, ambito),
      getUoms(),
    ]);

    return lines.map((l) => {
      const p = productos.get(l.product_id[0]);
      const lineUom = l.product_uom_id ? uoms.get(l.product_uom_id[0]) : undefined;
      const prodUom = p ? uoms.get(p.uom_id[0]) : undefined;
      // Misma lógica que _compute_quantity: a la unidad de referencia (÷ factor) y de ahí a la unidad del producto (× factor).
      const convertible = lineUom && prodUom && lineUom.category_id[0] === prodUom.category_id[0] && lineUom.factor > 0;
      const qty = convertible ? (l.quantity / lineUom.factor) * prodUom.factor : l.quantity;
      return {
        producto: p?.name ?? l.product_id[1],
        productId: l.product_id[0],
        nombrePantalla: p?.display_name ?? l.product_id[1],
        refInterna: (p && p.default_code) || '',
        fecha: l.date,
        cantidad: (l.balance >= 0 ? 1 : -1) * Math.abs(qty),
        importe: l.balance,
        proveedor: l.partner_id ? l.partner_id[1] : '',
        comprobante: l.move_name || '',
        categoria: p?.categ_id[1] ?? '',
      };
    });
  });
}

/** Cantidad de la línea pasada a la unidad del producto (misma lógica que _compute_quantity). */
function aUnidadProducto(qty: number, lineUom: Uom | undefined, prodUom: Uom | undefined): number {
  const convertible = lineUom && prodUom && lineUom.category_id[0] === prodUom.category_id[0] && lineUom.factor > 0;
  return convertible ? (qty / lineUom.factor) * prodUom.factor : qty;
}

/** Líneas de órdenes de compra confirmadas de Materia Prima que todavía no se recibieron completas, con su fecha prevista de entrega. */
export async function getOcPendientes(empresaIds?: number[], ambito: Ambito = 'mp'): Promise<OcPendienteLinea[]> {
  const { seleccion } = await resolverEmpresas(empresaIds);
  return withTtlCache(`rotacion-gasto-detalle:oc-pendientes:${seleccion.join(',')}${ambito === 'mp' ? '' : ':' + ambito}`, CACHE_TTL_MS, async () => {
    type Line = {
      id: number;
      product_id: [number, string];
      order_id: [number, string];
      product_qty: number;
      qty_received: number;
      product_uom: [number, string];
      date_planned: string | false;
      price_unit: number;
      currency_id: [number, string] | false;
    };
    const [lines, productos, uoms] = await Promise.all([
      searchReadAll<Line>({
        model: 'purchase.order.line',
        domain: [
          ['order_id.state', 'in', ['purchase', 'done']],
          ['order_id.company_id', 'in', seleccion],
          ['display_type', '=', false],
          ...domainDe(ambito),
        ],
        fields: ['product_id', 'order_id', 'product_qty', 'qty_received', 'product_uom', 'date_planned', 'price_unit', 'currency_id'],
        order: 'date_planned asc, id asc',
      }),
      getProductos(true, ambito),
      getUoms(),
    ]);
    const pendientes = lines.filter((l) => l.product_qty - l.qty_received > 0);
    const orderIds = [...new Set(pendientes.map((l) => l.order_id[0]))];
    type Order = {
      id: number;
      partner_id: [number, string];
      date_approve: string | false;
      date_order: string | false;
      payment_term_id: [number, string] | false;
      invoice_ids: number[];
      currency_id: [number, string];
    };
    const orders = orderIds.length
      ? await searchReadAll<Order>({
          model: 'purchase.order',
          domain: [['id', 'in', orderIds]],
          fields: ['partner_id', 'date_approve', 'date_order', 'payment_term_id', 'invoice_ids', 'currency_id'],
        })
      : [];
    const orderById = new Map(orders.map((o) => [o.id, o]));
    const [recepciones, pagadoPorOrden, sinImputarPorProveedor] = await Promise.all([
      getRecepcionesPorLinea(pendientes.map((l) => l.id as number)),
      getPagadoPorOrden(orders),
      getPagosSinImputar([...new Set(orders.map((o) => o.partner_id[0]))]),
    ]);

    return pendientes.map((l) => {
      const p = productos.get(l.product_id[0]);
      const o = orderById.get(l.order_id[0]);
      // Si la línea tiene recepción validada pero se devolvió entera (qty_received = 0), no cuenta como recibida.
      const rec = l.qty_received > 0 ? recepciones.get(l.id as number) : recepciones.get(l.id as number)?.soloAbierta;
      const lineUom = uoms.get(l.product_uom[0]);
      const prodUom = p ? uoms.get(p.uom_id[0]) : undefined;
      const conv = (q: number) => aUnidadProducto(q, lineUom, prodUom);
      return {
        lineaId: l.id as number,
        ordenId: l.order_id[0],
        productId: l.product_id[0],
        nombrePantalla: p?.display_name ?? l.product_id[1],
        categoria: p?.categ_id[1] ?? '',
        orden: l.order_id[1],
        proveedor: o ? o.partner_id[1] : '',
        fechaOrden: String((o && (o.date_approve || o.date_order)) || '').slice(0, 10),
        fechaPrevista: String(l.date_planned || '').slice(0, 10),
        pedida: conv(l.product_qty),
        recibida: conv(l.qty_received),
        pendiente: conv(l.product_qty - l.qty_received),
        precioUnitario: l.price_unit,
        moneda: l.currency_id ? l.currency_id[1] : '',
        condicionPago: o?.payment_term_id ? o.payment_term_id[1] : '',
        pagadoFacturas: o ? (pagadoPorOrden.get(o.id) ?? 0) : 0,
        pagosSinImputar: o ? (sinImputarPorProveedor.get(`${o.partner_id[0]}|${o.currency_id[1]}`) ?? 0) : 0,
        ultimaRecepcion: rec?.ultima ?? '',
        recepcionProgramada: rec?.programada ?? '',
        remitoAbierto: rec?.remito ?? '',
        unidadCompra: l.product_uom[1],
        unidadProducto: p?.uom_id[1] ?? '',
        factorUnidad: conv(1),
        precioUnitarioProducto: conv(1) > 0 ? l.price_unit / conv(1) : l.price_unit,
      };
    });
  });
}

export interface RecepcionSinFacturarLinea {
  orden: string;
  proveedor: string;
  productId: number;
  nombrePantalla: string;
  fechaOrden: string;
  /** Cantidades en la unidad de compra de la línea. */
  recibida: number;
  facturada: number;
  diferencia: number;
  ultimaRecepcion: string;
  precioUnitario: number;
  moneda: string;
  unidadCompra: string;
  /** diferencia × precio unitario, en la moneda de la OC. */
  importePendiente: number;
  condicionPago: string;
  /** `product_qty` de la línea, en la unidad de compra. */
  pedida: number;
  /** Lo recibido supera 1,5 veces lo pedido: probable unidad de compra mal cargada en la OC (p. ej. conos cargados como metros). */
  revisarUnidad: boolean;
}

/**
 * Líneas de OC confirmadas de Materia Prima con más cantidad recibida que facturada. Sin límite de antigüedad:
 * las facturas viejas cargadas sin vincular a la OC dejan `qty_invoiced` en 0, por eso va la fecha de la orden para filtrar.
 */
export async function getRecepcionesSinFacturarDetalle(empresaIds?: number[], ambito: Ambito = 'mp'): Promise<RecepcionSinFacturarLinea[]> {
  const { seleccion } = await resolverEmpresas(empresaIds);
  return withTtlCache(`rotacion-gasto-detalle:sin-facturar:${seleccion.join(',')}${ambito === 'mp' ? '' : ':' + ambito}`, CACHE_TTL_MS, async () => {
    type Line = {
      id: number;
      product_id: [number, string];
      order_id: [number, string];
      partner_id: [number, string] | false;
      product_qty: number;
      qty_received: number;
      qty_invoiced: number;
      price_unit: number;
      product_uom: [number, string];
      currency_id: [number, string] | false;
    };
    const [lines, productos] = await Promise.all([
      searchReadAll<Line>({
        model: 'purchase.order.line',
        domain: [['order_id.state', 'in', ['purchase', 'done']], ['order_id.company_id', 'in', seleccion], ['display_type', '=', false], ...domainDe(ambito)],
        fields: ['product_id', 'order_id', 'partner_id', 'product_qty', 'qty_received', 'qty_invoiced', 'price_unit', 'product_uom', 'currency_id'],
        order: 'order_id asc, id asc',
      }),
      getProductos(true, ambito),
    ]);
    const sinFacturar = lines.filter((l) => l.qty_received - l.qty_invoiced > 1e-6);
    const orderIds = [...new Set(sinFacturar.map((l) => l.order_id[0]))];
    const orders = orderIds.length
      ? await searchReadAll<{ id: number; date_approve: string | false; date_order: string | false; payment_term_id: [number, string] | false }>({
          model: 'purchase.order',
          domain: [['id', 'in', orderIds]],
          fields: ['date_approve', 'date_order', 'payment_term_id'],
        })
      : [];
    const orderById = new Map(orders.map((o) => [o.id, o]));
    const recepciones = await getRecepcionesPorLinea(sinFacturar.map((l) => l.id));
    return sinFacturar.map((l) => {
      const o = orderById.get(l.order_id[0]);
      return {
        orden: l.order_id[1],
        proveedor: l.partner_id ? l.partner_id[1].trim() : '',
        productId: l.product_id[0],
        nombrePantalla: productos.get(l.product_id[0])?.display_name ?? l.product_id[1],
        fechaOrden: String((o && (o.date_approve || o.date_order)) || '').slice(0, 10),
        recibida: l.qty_received,
        facturada: l.qty_invoiced,
        diferencia: l.qty_received - l.qty_invoiced,
        ultimaRecepcion: recepciones.get(l.id)?.ultima ?? '',
        precioUnitario: l.price_unit,
        moneda: l.currency_id ? l.currency_id[1] : '',
        unidadCompra: l.product_uom[1],
        importePendiente: (l.qty_received - l.qty_invoiced) * l.price_unit,
        condicionPago: o?.payment_term_id ? o.payment_term_id[1] : '',
        pedida: l.product_qty,
        revisarUnidad: l.qty_received > 1.5 * l.product_qty,
      };
    });
  });
}

interface RecepcionLinea {
  ultima: string;
  programada: string;
  remito: string;
  /** Misma info sin la fecha de última recepción (líneas sin nada recibido neto). */
  soloAbierta?: RecepcionLinea;
}

/** Fecha AR (yyyy-mm-dd) de un datetime UTC de Odoo ("yyyy-mm-dd hh:mm:ss"). */
function fechaArgentina(utc: string | false): string {
  if (!utc) return '';
  const d = new Date(`${utc.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? String(utc).slice(0, 10) : new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Por línea de OC, a partir de sus stock.move: último `date_done` de remitos de entrada
 * validados (movimiento hecho y con cantidad) y `scheduled_date` del remito de entrada abierto.
 */
async function getRecepcionesPorLinea(lineIds: number[]): Promise<Map<number, RecepcionLinea>> {
  type Move = { purchase_line_id: [number, string]; picking_id: [number, string]; state: string; quantity: number };
  type Picking = { id: number; name: string; state: string; date_done: string | false; scheduled_date: string | false; picking_type_code: string };
  const moves = (
    await inBatches(chunks(lineIds, 500), MAX_PARALLEL, (ids) =>
      searchReadAll<Move>({
        model: 'stock.move',
        domain: [['purchase_line_id', 'in', ids], ['picking_id', '!=', false]],
        fields: ['purchase_line_id', 'picking_id', 'state', 'quantity'],
      })
    )
  ).flat();
  const pickIds = [...new Set(moves.map((m) => m.picking_id[0]))];
  const picks = (
    await inBatches(chunks(pickIds, 500), MAX_PARALLEL, (ids) =>
      searchReadAll<Picking>({ model: 'stock.picking', domain: [['id', 'in', ids]], fields: ['name', 'state', 'date_done', 'scheduled_date', 'picking_type_code'] })
    )
  ).flat();
  const pickById = new Map(picks.map((p) => [p.id, p]));

  const out = new Map<number, RecepcionLinea>();
  for (const m of moves) {
    const pk = pickById.get(m.picking_id[0]);
    if (!pk || pk.picking_type_code !== 'incoming') continue;
    const lid = m.purchase_line_id[0];
    const e = out.get(lid) ?? { ultima: '', programada: '', remito: '' };
    if (pk.state === 'done' && m.state === 'done' && m.quantity > 0) {
      const f = fechaArgentina(pk.date_done);
      if (f > e.ultima) e.ultima = f;
    }
    if (!['done', 'cancel', 'draft'].includes(pk.state) && !['done', 'cancel'].includes(m.state)) {
      const f = fechaArgentina(pk.scheduled_date);
      if (f && (!e.programada || f < e.programada)) {
        e.programada = f;
        e.remito = pk.name;
      }
    }
    out.set(lid, e);
  }
  for (const e of out.values()) e.soloAbierta = { ultima: '', programada: e.programada, remito: e.remito };
  return out;
}

/** Cancelado de las facturas publicadas (neto de notas de crédito) de cada OC. */
async function getPagadoPorOrden(orders: { id: number; invoice_ids: number[] }[]): Promise<Map<number, number>> {
  type Inv = { id: number; move_type: string; state: string; amount_total: number; amount_residual: number };
  const invIds = [...new Set(orders.flatMap((o) => o.invoice_ids))];
  const invs = (
    await inBatches(chunks(invIds, 500), MAX_PARALLEL, (ids) =>
      searchReadAll<Inv>({ model: 'account.move', domain: [['id', 'in', ids]], fields: ['move_type', 'state', 'amount_total', 'amount_residual'] })
    )
  ).flat();
  const invById = new Map(invs.map((i) => [i.id, i]));
  const out = new Map<number, number>();
  for (const o of orders) {
    let pagado = 0;
    for (const id of o.invoice_ids) {
      const i = invById.get(id);
      if (!i || i.state !== 'posted') continue;
      pagado += (i.move_type === 'in_refund' ? -1 : 1) * (i.amount_total - i.amount_residual);
    }
    out.set(o.id, pagado);
  }
  return out;
}

/** Pagos salientes publicados de cada proveedor que no se imputaron a ninguna factura, sumados por proveedor y moneda ("id|MONEDA"). */
async function getPagosSinImputar(partnerIds: number[]): Promise<Map<string, number>> {
  type Pay = { partner_id: [number, string]; amount: number; currency_id: [number, string]; reconciled_bill_ids: number[]; is_reconciled: boolean };
  const pays = (
    await inBatches(chunks(partnerIds, 500), MAX_PARALLEL, (ids) =>
      searchReadAll<Pay>({
        model: 'account.payment',
        domain: [['payment_type', '=', 'outbound'], ['partner_type', '=', 'supplier'], ['state', 'in', ['posted', 'paid']], ['partner_id', 'in', ids]],
        fields: ['partner_id', 'amount', 'currency_id', 'reconciled_bill_ids', 'is_reconciled'],
      })
    )
  ).flat();
  const out = new Map<string, number>();
  for (const p of pays) {
    if (p.reconciled_bill_ids.length > 0 || p.is_reconciled) continue;
    const k = `${p.partner_id[0]}|${p.currency_id[1]}`;
    out.set(k, (out.get(k) ?? 0) + p.amount);
  }
  return out;
}

const MES_ABBR = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

type SvlGroup = OdooReadGroupResult & { product_id: [number, string] | false; quantity: number; value: number };

/** Stock y valor al cierre de dic del año anterior y de cada mes cerrado del año, de todos los productos con movimiento. */
export async function getStockDetalle(empresaIds?: number[], ambito: Ambito = 'mp'): Promise<StockDetalleResult> {
  const { seleccion } = await resolverEmpresas(empresaIds);
  const today = getArgentinaTodayIso();
  const year = Number(today.slice(0, 4));
  const lastClosed = Number(today.slice(5, 7)) - 1; // el mes en curso no se incluye
  return withTtlCache(`rotacion-gasto-detalle:stock:${today.slice(0, 7)}:${seleccion.join(',')}${ambito === 'mp' ? '' : ':' + ambito}`, CACHE_TTL_MS, async () => {
    const cortes = [{ label: `31-dic-${year - 1}`, limite: `${year}-01-01` }];
    for (let m = 1; m <= lastClosed; m++) {
      const { endExclusive } = monthBounds(`${year}-${String(m).padStart(2, '0')}`);
      const ultimoDia = new Date(Date.parse(`${endExclusive}T00:00:00Z`) - 86_400_000).getUTCDate();
      cortes.push({ label: `${ultimoDia}-${MES_ABBR[m - 1]}-${year}`, limite: endExclusive });
    }

    const [productos, porCorte] = await Promise.all([
      // Materia Prima conserva su comportamiento (todos los productos con movimiento); Reventa se limita a su categoría.
      getProductos(ambito !== 'mp', ambito),
      inBatches(cortes, MAX_PARALLEL, async (c) => {
        const groups = (await readGroup({
          model: 'stock.valuation.layer',
          domain: [['company_id', 'in', seleccion], ['create_date', '<', `${c.limite} 00:00:00`], ...(ambito !== 'mp' ? domainDe(ambito) : [])],
          fields: ['quantity:sum', 'value:sum'],
          groupBy: ['product_id'],
          lazy: false,
        })) as SvlGroup[];
        const map = new Map<number, { cantidad: number; valor: number }>();
        for (const g of groups) if (g.product_id) map.set(g.product_id[0], { cantidad: g.quantity, valor: g.value });
        return map;
      }),
    ]);

    const ids = new Set<number>();
    for (const m of porCorte) for (const id of m.keys()) ids.add(id);
    const rows: StockProductoRow[] = [];
    for (const id of ids) {
      const cortesRow = porCorte.map((m) => m.get(id) ?? { cantidad: 0, valor: 0 });
      // Solo productos con alguna cantidad o valor distinto de cero en algún corte.
      if (!cortesRow.some((c) => c.cantidad || c.valor)) continue;
      const p = productos.get(id);
      rows.push({
        codigo: (p && p.default_code) || '',
        productId: id,
        producto: p?.name ?? `Producto ${id}`,
        nombrePantalla: p?.display_name ?? `Producto ${id}`,
        categoria: p?.categ_id[1] ?? '',
        unidad: p?.uom_id[1] ?? '',
        cortes: cortesRow,
      });
    }
    rows.sort((a, b) => a.nombrePantalla.localeCompare(b.nombrePantalla, 'es'));
    return { cortes: cortes.map((c) => c.label), productos: rows };
  });
}
