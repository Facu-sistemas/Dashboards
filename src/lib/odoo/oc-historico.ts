import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { inBatches, resolverEmpresas } from './rotacion-gasto';

/**
 * Histórico de órdenes de compra confirmadas (purchase / done) de todos los proveedores, para el piloto de escenarios del
 * presupuesto de compras: por proveedor, si se le compra con IVA (Frontera Living) o sin IVA (Presupuesto) y con qué condición
 * de pago. Solo lectura. Una fila por OC y, aparte, una por línea de OC (con los impuestos de la línea).
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
export const OC_HISTORICO_DESDE = '2025-12-01';

export interface OcHistoricoRow {
  compania: string;
  orden: string;
  proveedor: string;
  fecha: string;
  condicionPago: string;
  detalleCondicion: string;
  totalSinImpuestos: number;
  impuestos: number;
  moneda: string;
  /** 'OC' o 'Factura de proveedor' (Presupuesto no usa órdenes de compra: registra la compra directo como factura). */
  origen: string;
}

export interface OcHistoricoLineaRow {
  compania: string;
  orden: string;
  proveedor: string;
  fecha: string;
  producto: string;
  impuestosLinea: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  impuestos: number;
  moneda: string;
  origen: string;
}

export interface OcHistoricoResult {
  ordenes: OcHistoricoRow[];
  lineas: OcHistoricoLineaRow[];
  /** Notas de crédito de proveedor publicadas, aparte para no mezclarlas con las compras (importes positivos, como en Odoo). */
  notasCredito: OcHistoricoRow[];
}

type Rel = [number, string] | false;
type Orden = {
  id: number;
  company_id: Rel;
  name: string;
  partner_id: Rel;
  date_approve: string | false;
  date_order: string | false;
  payment_term_id: Rel;
  amount_untaxed: number;
  amount_tax: number;
  currency_id: Rel;
};
type Linea = {
  order_id: [number, string];
  product_id: Rel;
  name: string;
  product_qty: number;
  price_unit: number;
  price_subtotal: number;
  price_tax: number;
  taxes_id: number[];
  currency_id: Rel;
};
type Factura = {
  id: number;
  company_id: Rel;
  name: string;
  partner_id: Rel;
  invoice_date: string | false;
  invoice_payment_term_id: Rel;
  amount_untaxed: number;
  amount_tax: number;
  currency_id: Rel;
};
type LineaFactura = {
  move_id: [number, string];
  product_id: Rel;
  name: string;
  quantity: number;
  price_unit: number;
  price_subtotal: number;
  price_total: number;
  tax_ids: number[];
  currency_id: Rel;
};
type TerminoLinea = { payment_id: [number, string]; value: string; value_amount: number; nb_days: number };

const VALOR_NO_PORCENTAJE: Record<string, string> = { balance: 'saldo', fixed: 'fijo' };
const num = (n: number) => String(n).replace('.', ',');

/** Mismo texto que la hoja "Condiciones de pago" del export de desembolsos (ej. "100% a 20 d"). */
function detalleTermino(ls: TerminoLinea[]): string {
  return ls.map((l) => `${l.value === 'percent' ? `${num(l.value_amount)}%` : VALOR_NO_PORCENTAJE[l.value] ?? l.value} a ${l.nb_days} d`).join(' + ');
}

const fecha = (o: Pick<Orden, 'date_approve' | 'date_order'>) => (o.date_approve || o.date_order || '').slice(0, 10);

export async function getOcHistorico(empresaIds?: number[]): Promise<OcHistoricoResult> {
  const { empresas, seleccion } = await resolverEmpresas(empresaIds);
  const presupuestoIds = empresas.filter((e) => seleccion.includes(e.id) && e.name.trim().toLowerCase() === 'presupuesto').map((e) => e.id);
  return withTtlCache(`oc-historico:v3:${seleccion.join(',')}:${OC_HISTORICO_DESDE}`, CACHE_TTL_MS, async () => {
    const ordenes = await searchReadAll<Orden>({
      model: 'purchase.order',
      domain: [
        ['state', 'in', ['purchase', 'done']],
        ['date_order', '>=', `${OC_HISTORICO_DESDE} 00:00:00`],
        ['company_id', 'in', seleccion],
      ],
      fields: ['company_id', 'name', 'partner_id', 'date_approve', 'date_order', 'payment_term_id', 'amount_untaxed', 'amount_tax', 'currency_id'],
      order: 'date_order asc, id asc',
    });

    const terminoIds = [...new Set(ordenes.flatMap((o) => (o.payment_term_id ? [o.payment_term_id[0]] : [])))];
    const ordenIds = ordenes.map((o) => o.id);
    const lotes: number[][] = [];
    for (let i = 0; i < ordenIds.length; i += 200) lotes.push(ordenIds.slice(i, i + 200));

    const [terminos, lineasPorLote] = await Promise.all([
      terminoIds.length
        ? searchReadAll<TerminoLinea & Record<string, unknown>>({
            model: 'account.payment.term.line',
            domain: [['payment_id', 'in', terminoIds]],
            fields: ['payment_id', 'value', 'value_amount', 'nb_days'],
            order: 'id asc',
          })
        : Promise.resolve([]),
      inBatches(lotes, 4, (ids) =>
        searchReadAll<Linea & Record<string, unknown>>({
          model: 'purchase.order.line',
          domain: [['order_id', 'in', ids], ['display_type', '=', false]],
          fields: ['order_id', 'product_id', 'name', 'product_qty', 'price_unit', 'price_subtotal', 'price_tax', 'taxes_id', 'currency_id'],
          order: 'order_id asc, id asc',
        })
      ),
    ]);
    const lineas = lineasPorLote.flat();

    const detalle = new Map<number, TerminoLinea[]>();
    for (const t of terminos) detalle.set(t.payment_id[0], [...(detalle.get(t.payment_id[0]) ?? []), t]);

    const impuestoIds = [...new Set(lineas.flatMap((l) => l.taxes_id))];
    const impuestos = impuestoIds.length
      ? await searchReadAll<{ id: number; name: string }>({ model: 'account.tax', domain: [['id', 'in', impuestoIds]], fields: ['name'], context: { active_test: false } })
      : [];
    const nombreImpuesto = new Map(impuestos.map((t) => [t.id, t.name]));

    // Presupuesto no tiene órdenes de compra: sus compras entran como facturas de proveedor publicadas.
    const facturas = presupuestoIds.length
      ? await searchReadAll<Factura & Record<string, unknown>>({
          model: 'account.move',
          domain: [['move_type', '=', 'in_invoice'], ['state', '=', 'posted'], ['invoice_date', '>=', OC_HISTORICO_DESDE], ['company_id', 'in', presupuestoIds]],
          fields: ['company_id', 'name', 'partner_id', 'invoice_date', 'invoice_payment_term_id', 'amount_untaxed', 'amount_tax', 'currency_id'],
          order: 'invoice_date asc, id asc',
        })
      : [];
    const notas = await searchReadAll<Factura & Record<string, unknown>>({
      model: 'account.move',
      domain: [['move_type', '=', 'in_refund'], ['state', '=', 'posted'], ['invoice_date', '>=', OC_HISTORICO_DESDE], ['company_id', 'in', seleccion]],
      fields: ['company_id', 'name', 'partner_id', 'invoice_date', 'invoice_payment_term_id', 'amount_untaxed', 'amount_tax', 'currency_id'],
      order: 'invoice_date asc, id asc',
    });
    const facturaIds = facturas.map((f) => f.id);
    const lotesF: number[][] = [];
    for (let i = 0; i < facturaIds.length; i += 200) lotesF.push(facturaIds.slice(i, i + 200));
    const lineasFactura = (
      await inBatches(lotesF, 4, (ids) =>
        searchReadAll<LineaFactura & Record<string, unknown>>({
          model: 'account.move.line',
          domain: [['move_id', 'in', ids], ['display_type', '=', 'product']],
          fields: ['move_id', 'product_id', 'name', 'quantity', 'price_unit', 'price_subtotal', 'price_total', 'tax_ids', 'currency_id'],
          order: 'move_id asc, id asc',
        })
      )
    ).flat();
    const terminosFactura = [...new Set([...facturas, ...notas].flatMap((f) => (f.invoice_payment_term_id ? [f.invoice_payment_term_id[0]] : [])))].filter((id) => !detalle.has(id));
    if (terminosFactura.length) {
      const extra = await searchReadAll<TerminoLinea & Record<string, unknown>>({ model: 'account.payment.term.line', domain: [['payment_id', 'in', terminosFactura]], fields: ['payment_id', 'value', 'value_amount', 'nb_days'], order: 'id asc' });
      for (const t of extra) detalle.set(t.payment_id[0], [...(detalle.get(t.payment_id[0]) ?? []), t]);
    }
    const impFacturaIds = [...new Set(lineasFactura.flatMap((l) => l.tax_ids))].filter((id) => !nombreImpuesto.has(id));
    if (impFacturaIds.length) {
      const extra = await searchReadAll<{ id: number; name: string }>({ model: 'account.tax', domain: [['id', 'in', impFacturaIds]], fields: ['name'], context: { active_test: false } });
      for (const t of extra) nombreImpuesto.set(t.id, t.name);
    }
    const factPorId = new Map(facturas.map((f) => [f.id, f]));

    const porId = new Map(ordenes.map((o) => [o.id, o]));
    const porNombre = new Map(ordenes.map((o) => [o.name, o]));
    const aFila = (f: Factura, origen: string): OcHistoricoRow => ({
      compania: f.company_id ? f.company_id[1] : '',
      orden: f.name,
      proveedor: f.partner_id ? f.partner_id[1] : '',
      fecha: f.invoice_date || '',
      condicionPago: f.invoice_payment_term_id ? f.invoice_payment_term_id[1] : '',
      detalleCondicion: f.invoice_payment_term_id ? detalleTermino(detalle.get(f.invoice_payment_term_id[0]) ?? []) : '',
      totalSinImpuestos: f.amount_untaxed,
      impuestos: f.amount_tax,
      moneda: f.currency_id ? f.currency_id[1] : '',
      origen,
    });
    return {
      notasCredito: notas.map((f) => aFila(f, 'Nota de crédito')),
      ordenes: ordenes.map((o) => ({
        compania: o.company_id ? o.company_id[1] : '',
        orden: o.name,
        proveedor: o.partner_id ? o.partner_id[1] : '',
        fecha: fecha(o),
        condicionPago: o.payment_term_id ? o.payment_term_id[1] : '',
        detalleCondicion: o.payment_term_id ? detalleTermino(detalle.get(o.payment_term_id[0]) ?? []) : '',
        totalSinImpuestos: o.amount_untaxed,
        impuestos: o.amount_tax,
        moneda: o.currency_id ? o.currency_id[1] : '',
        origen: 'OC',
      })).concat(
        facturas.map((f) => ({
          compania: f.company_id ? f.company_id[1] : '',
          orden: f.name,
          proveedor: f.partner_id ? f.partner_id[1] : '',
          fecha: f.invoice_date || '',
          condicionPago: f.invoice_payment_term_id ? f.invoice_payment_term_id[1] : '',
          detalleCondicion: f.invoice_payment_term_id ? detalleTermino(detalle.get(f.invoice_payment_term_id[0]) ?? []) : '',
          totalSinImpuestos: f.amount_untaxed,
          impuestos: f.amount_tax,
          moneda: f.currency_id ? f.currency_id[1] : '',
          origen: 'Factura de proveedor',
        }))
      ),
      lineas: lineas.flatMap((l) => {
        const o = porId.get(l.order_id[0]) ?? porNombre.get(l.order_id[1]);
        if (!o) return [];
        return [{
          compania: o.company_id ? o.company_id[1] : '',
          orden: o.name,
          proveedor: o.partner_id ? o.partner_id[1] : '',
          fecha: fecha(o),
          producto: l.product_id ? l.product_id[1] : l.name,
          impuestosLinea: l.taxes_id.map((id) => nombreImpuesto.get(id) ?? String(id)).join(', '),
          cantidad: l.product_qty,
          precioUnitario: l.price_unit,
          subtotal: l.price_subtotal,
          impuestos: l.price_tax,
          moneda: l.currency_id ? l.currency_id[1] : o.currency_id ? o.currency_id[1] : '',
          origen: 'OC',
        }];
      }).concat(
        lineasFactura.flatMap((l) => {
          const f = factPorId.get(l.move_id[0]);
          if (!f) return [];
          return [{
            compania: f.company_id ? f.company_id[1] : '',
            orden: f.name,
            proveedor: f.partner_id ? f.partner_id[1] : '',
            fecha: f.invoice_date || '',
            producto: l.product_id ? l.product_id[1] : l.name,
            impuestosLinea: l.tax_ids.map((id) => nombreImpuesto.get(id) ?? String(id)).join(', '),
            cantidad: l.quantity,
            precioUnitario: l.price_unit,
            subtotal: l.price_subtotal,
            impuestos: l.price_total - l.price_subtotal,
            moneda: l.currency_id ? l.currency_id[1] : f.currency_id ? f.currency_id[1] : '',
            origen: 'Factura de proveedor',
          }];
        })
      ),
    };
  });
}
