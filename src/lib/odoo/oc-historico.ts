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
}

export interface OcHistoricoResult {
  ordenes: OcHistoricoRow[];
  lineas: OcHistoricoLineaRow[];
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
type TerminoLinea = { payment_id: [number, string]; value: string; value_amount: number; nb_days: number };

const VALOR_NO_PORCENTAJE: Record<string, string> = { balance: 'saldo', fixed: 'fijo' };
const num = (n: number) => String(n).replace('.', ',');

/** Mismo texto que la hoja "Condiciones de pago" del export de desembolsos (ej. "100% a 20 d"). */
function detalleTermino(ls: TerminoLinea[]): string {
  return ls.map((l) => `${l.value === 'percent' ? `${num(l.value_amount)}%` : VALOR_NO_PORCENTAJE[l.value] ?? l.value} a ${l.nb_days} d`).join(' + ');
}

const fecha = (o: Pick<Orden, 'date_approve' | 'date_order'>) => (o.date_approve || o.date_order || '').slice(0, 10);

export async function getOcHistorico(empresaIds?: number[]): Promise<OcHistoricoResult> {
  const { seleccion } = await resolverEmpresas(empresaIds);
  return withTtlCache(`oc-historico:${seleccion.join(',')}:${OC_HISTORICO_DESDE}`, CACHE_TTL_MS, async () => {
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

    const porId = new Map(ordenes.map((o) => [o.id, o]));
    const porNombre = new Map(ordenes.map((o) => [o.name, o]));
    return {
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
      })),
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
        }];
      }),
    };
  });
}
