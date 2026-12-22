import { readGroup, searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { getArgentinaTodayIso } from './oee';
import { EMPRESAS_GRUPO, TRAMOS, partnersExcluidosMedicion, tipoDeCompania, type ClaveTramo } from './finanzas-credito';

/**
 * Histórico de Finanzas > Riesgo de crédito reconstruido hacia atrás desde Odoo, una vez por semana desde el 1° de enero.
 * No es una foto de ese día: se calcula con lo que Odoo sabe hoy (cuándo se conciliaron los pagos, cuándo se recibió y rechazó
 * cada cheque). Sirve para ver la tendencia mientras no haya fotos congeladas; las fotos reales tienen prioridad en pantalla.
 *  - Cartera vencida y antigüedad: saldo de cada factura ese día = saldo de hoy + lo conciliado después de ese día.
 *  - Por cobrar: saldo contable acumulado de la cuenta de deudores por ventas (incluye cobros todavía sin aplicar).
 *  - Cheques en cartera: recibidos hasta ese día, con fecha de pago de ese día en adelante y no rechazados todavía ese día.
 *  - Pedidos sin entregar: no se reconstruyen (Odoo no guarda cuándo se entregó cada pedido), solo salen de las fotos.
 */

/** Cartera de una empresa en un corte. */
export interface CarteraCorte {
  carteraAbierta: number;
  vencida: number;
  pctVencida: number | null;
  tramos: Record<ClaveTramo, number>;
}

export interface PuntoHistorico extends CarteraCorte {
  fecha: string; // YYYY-MM-DD
  /** La misma cartera abierta por empresa (factura = Frontera Living, presupuesto = compañía Presupuesto). */
  porEmpresa: { factura: CarteraCorte; presupuesto: CarteraCorte };
  porCobrar: number;
  cheques: number;
}

const DIA = 86_400_000;
const sumarDias = (iso: string, n: number) => new Date(Date.parse(iso) + n * DIA).toISOString().slice(0, 10);
const dias = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / DIA);
const DESDE = () => `${getArgentinaTodayIso().slice(0, 4)}-01-01`;

/** Un corte por semana: hoy y cada 7 días hacia atrás hasta el 1° de enero. */
export function fechasDeCorte(hoy: string, desde: string): string[] {
  const out: string[] = [];
  for (let f = hoy; f >= desde; f = sumarDias(f, -7)) out.push(f);
  return out.reverse();
}

async function calcular(): Promise<PuntoHistorico[]> {
  const hoy = getArgentinaTodayIso();
  const excluidos = await partnersExcluidosMedicion();
  const desde = DESDE();
  const cortes = fechasDeCorte(hoy, desde);
  // Las facturas con plazo largo (hasta 180 días) emitidas antes de enero pueden seguir abiertas en enero.
  const desdeFacturas = sumarDias(desde, -240);

  type Factura = { id: number; company_id: [number, string] | false; invoice_date: string | false; invoice_date_due: string | false; amount_residual_signed: number };
  type Conciliacion = { debit_move_id: [number, string]; amount: number; max_date: string };
  type Linea = { id: number; move_id: [number, string] };
  type Cheque = { amount: number; date_abstract_payment: string | false; payment_date: string; state: string; reject_date: string | false };

  const [facturas, conciliaciones, saldoPrevio, movimientoDiario, cheques] = await Promise.all([
    searchReadAll<Factura>({
      model: 'account.move',
      domain: [
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['partner_id', 'not in', excluidos],
        '|',
        ['invoice_date', '>=', desdeFacturas],
        ['payment_state', 'in', ['not_paid', 'partial']],
      ],
      fields: ['company_id', 'invoice_date', 'invoice_date_due', 'amount_residual_signed'],
    }),
    searchReadAll<Conciliacion>({
      model: 'account.partial.reconcile',
      domain: [
        ['max_date', '>', desde],
        ['debit_move_id.move_id.move_type', '=', 'out_invoice'],
        ['debit_move_id.partner_id', 'not in', excluidos],
      ],
      fields: ['debit_move_id', 'amount', 'max_date'],
    }),
    readGroup({
      model: 'account.move.line',
      domain: [['account_id.account_type', '=', 'asset_receivable'], ['parent_state', '=', 'posted'], ['date', '<=', desde], ['partner_id', 'not in', EMPRESAS_GRUPO]],
      fields: ['balance'],
      groupBy: [],
    }) as unknown as Promise<{ balance: number }[]>,
    readGroup({
      model: 'account.move.line',
      domain: [['account_id.account_type', '=', 'asset_receivable'], ['parent_state', '=', 'posted'], ['date', '>', desde], ['partner_id', 'not in', EMPRESAS_GRUPO]],
      fields: ['balance'],
      groupBy: ['date:day'],
      lazy: false,
    }) as unknown as Promise<({ balance: number; __range?: Record<string, { from: string | false }> } & Record<string, unknown>)[]>,
    searchReadAll<Cheque>({
      model: 'account.third.check',
      domain: [['payment_date', '>=', desde], ['partner_id', 'not in', EMPRESAS_GRUPO]],
      fields: ['amount', 'date_abstract_payment', 'payment_date', 'state', 'reject_date'],
    }),
  ]);

  // Línea de deudores de cada conciliación → factura a la que pertenece.
  const idsLinea = [...new Set(conciliaciones.map((c) => c.debit_move_id[0]))];
  const facturaDeLinea = new Map<number, number>();
  for (let i = 0; i < idsLinea.length; i += 3000) {
    const lote = await searchReadAll<Linea>({ model: 'account.move.line', domain: [['id', 'in', idsLinea.slice(i, i + 3000)]], fields: ['move_id'] });
    for (const l of lote) facturaDeLinea.set(l.id, l.move_id[0]);
  }
  const pagosPosteriores = new Map<number, { fecha: string; monto: number }[]>();
  for (const c of conciliaciones) {
    const f = facturaDeLinea.get(c.debit_move_id[0]);
    if (f === undefined) continue;
    const lista = pagosPosteriores.get(f) ?? [];
    lista.push({ fecha: c.max_date, monto: c.amount });
    pagosPosteriores.set(f, lista);
  }

  // Saldo contable acumulado de deudores por ventas, día a día.
  const porDia = new Map<string, number>();
  for (const g of movimientoDiario) {
    const dia = g.__range?.['date:day']?.from;
    if (dia) porDia.set(dia.slice(0, 10), g.balance);
  }
  const dia0 = [...porDia.keys()].sort();
  const saldoAl = (corte: string) => {
    let s = saldoPrevio[0]?.balance ?? 0;
    for (const d of dia0) if (d <= corte) s += porDia.get(d)!;
    return s;
  };

  const vacio = (): CarteraCorte => ({ carteraAbierta: 0, vencida: 0, pctVencida: null, tramos: { d30: 0, d60: 0, d90: 0, d90mas: 0 } });
  const cerrar = (c: CarteraCorte): CarteraCorte => ({ ...c, pctVencida: c.carteraAbierta > 0 ? (c.vencida / c.carteraAbierta) * 100 : null });

  return cortes.map((corte) => {
    const total = vacio();
    const parte = { factura: vacio(), presupuesto: vacio() };
    for (const f of facturas) {
      if (!f.invoice_date || f.invoice_date > corte) continue;
      let saldo = f.amount_residual_signed;
      for (const p of pagosPosteriores.get(f.id) ?? []) if (p.fecha > corte) saldo += p.monto;
      if (saldo < 0.5) continue;
      const emp = parte[tipoDeCompania(f.company_id ? f.company_id[0] : 1) === 'Presupuesto' ? 'presupuesto' : 'factura'];
      total.carteraAbierta += saldo;
      emp.carteraAbierta += saldo;
      if (f.invoice_date_due && f.invoice_date_due < corte) {
        const atraso = dias(f.invoice_date_due, corte);
        const clave = TRAMOS.find((t) => atraso >= t.desde && atraso <= t.hasta)!.clave;
        total.vencida += saldo;
        total.tramos[clave] += saldo;
        emp.vencida += saldo;
        emp.tramos[clave] += saldo;
      }
    }
    const cheq = cheques
      .filter((c) => (!c.date_abstract_payment || c.date_abstract_payment <= corte) && c.payment_date >= corte && !(c.state === 'rejected' && c.reject_date && c.reject_date <= corte))
      // Hoy, un cheque rechazado sin fecha de rechazo cargada tampoco cuenta (igual que en el resumen).
      .filter((c) => !(c.state === 'rejected' && !c.reject_date))
      .reduce((s, c) => s + c.amount, 0);
    return { fecha: corte, ...cerrar(total), porEmpresa: { factura: cerrar(parte.factura), presupuesto: cerrar(parte.presupuesto) }, porCobrar: saldoAl(corte), cheques: cheq };
  });
}

export function getHistoricoCredito(): Promise<PuntoHistorico[]> {
  return withTtlCache('finanzas-credito:historico:v2', 30 * 60 * 1000, calcular);
}
