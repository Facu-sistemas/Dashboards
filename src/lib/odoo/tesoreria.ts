import { searchReadAll } from './client';
import type { OdooDomain } from './types';

/**
 * La base de tesorería de Finanzas (lo cobrado y lo pagado por efectivo, banco y cheques), con los mismos filtros de
 * Contabilidad > Apuntes contables con los que la arma Anto. Contrastada con su planilla (Base de datos tesorería, 2026):
 * pagos por banco y cobranzas coinciden casi al millón; efectivo coincide en los meses recientes. Solo lectura.
 */

export interface Medios {
  efectivo: number;
  banco: number;
  cheque: number;
}

export interface MesTesoreria {
  cobros: Medios;
  pagos: Medios;
  /** Entradas por banco que son préstamos: es plata que entra, pero no es una cobranza. */
  prestamos: number;
}

type M2O = [number, string] | false;

/** Cajas que cuentan como efectivo en los pagos. */
const CAJAS = ['1.1.0.10.001', '1.1.0.10.024', '1.1.0.10.025', '1.1.0.10.026', '1.1.0.10.027', '1.1.0.10.029'];
const PAGOS_PENDIENTES = '111300000004';
/** Gastos que aparecen al conciliar el banco (débitos, comisiones e impuesto a las transacciones). */
const GASTOS_BANCARIOS = ['4.2.0.50.004', '4.2.0.50.007', '4.2.0.50.008'];
const PREFIJO_PRESTAMOS = '2.1.0.20.';

export async function getTesoreria(year: number, companyIds: number[]): Promise<Map<string, MesTesoreria>> {
  const cuentas = await searchReadAll<{ id: number; code: string }>({ model: 'account.account', domain: [['company_id', 'in', companyIds]], fields: ['code'] });
  const ids = (f: (code: string) => boolean) => cuentas.filter((c) => f(c.code || '')).map((c) => c.id);
  const desde = `${year}-01-01`;
  const hasta = `${year + 1}-01-01`;
  const base: OdooDomain = [
    ['parent_state', '=', 'posted'],
    ['company_id', 'in', companyIds],
    ['date', '>=', desde],
    ['date', '<', hasta],
  ];
  type Linea = { date: string; debit: number; credit: number; move_id: M2O };
  const lineas = (domain: OdooDomain) => searchReadAll<Linea>({ model: 'account.move.line', domain: [...base, ...domain], fields: ['date', 'debit', 'credit', 'move_id'] });
  const cheques = (domain: OdooDomain) =>
    searchReadAll<{ payment_date: string; amount: number }>({
      model: 'account.third.check',
      domain: [['company_id', 'in', companyIds], ['partner_id', 'not ilike', 'Presupuesto'], ['payment_date', '>=', desde], ['payment_date', '<', hasta], ...domain],
      fields: ['payment_date', 'amount'],
    });

  const [pagoBanco, gastoBancario, pagoEfectivo, pagoCheque, cobroEfectivo, cobroBanco, cobroCheque] = await Promise.all([
    lineas([['account_id', 'in', ids((c) => c === PAGOS_PENDIENTES)], ['credit', '>=', 1], ['name', 'not ilike', 'transferir desde'], ['ref', 'not ilike', 'FIMA']]),
    lineas([['account_id', 'in', ids((c) => GASTOS_BANCARIOS.includes(c))]]),
    lineas([['account_id', 'in', ids((c) => CAJAS.includes(c))], ['credit', '>=', 1], ['name', 'not ilike', 'transferir desde'], ['name', 'not ilike', 'no tomar']]),
    cheques([['state', '=', 'handed']]),
    lineas([
      ['debit', '!=', 0],
      ['name', 'not ilike', 'Transferir'],
      ['name', 'not ilike', 'Depósito'],
      ['ref', 'not ilike', 'Venta de cheques'],
      ['ref', 'not ilike', 'Ajuste saldo proveedor'],
      ['partner_id', 'not ilike', 'Presupuesto'],
      '|',
      ['account_id', 'ilike', 'EFECTIVO'],
      ['account_id', 'ilike', 'DOLARES'],
    ]),
    lineas([
      ['account_id', 'ilike', 'recibos pendientes'],
      ['name', 'not ilike', 'Transferir a'],
      ['name', 'not ilike', 'Depósito de cheque'],
      ['name', 'not ilike', 'Venta de cheques'],
      ['ref', 'not ilike', 'ART'],
      ['ref', 'not ilike', 'Reintegro plan primer paso'],
      ['ref', 'not ilike', 'RESCATE FIMA'],
    ]),
    cheques([]),
  ]);

  // Los préstamos entran por la misma cuenta que las cobranzas: se reconocen por la otra línea del asiento.
  const asientos = [...new Set(cobroBanco.filter((l) => l.debit > 0 && l.move_id).map((l) => (l.move_id as [number, string])[0]))];
  const conPrestamo = asientos.length
    ? await searchReadAll<{ move_id: M2O }>({
        model: 'account.move.line',
        domain: [['move_id', 'in', asientos], ['account_id', 'in', ids((c) => c.startsWith(PREFIJO_PRESTAMOS))]],
        fields: ['move_id'],
      })
    : [];
  const prestamos = new Set(conPrestamo.map((l) => (l.move_id ? l.move_id[0] : 0)));

  const out = new Map<string, MesTesoreria>();
  const del = (fecha: string) => {
    const mes = fecha.slice(0, 7);
    const m = out.get(mes) ?? { cobros: { efectivo: 0, banco: 0, cheque: 0 }, pagos: { efectivo: 0, banco: 0, cheque: 0 }, prestamos: 0 };
    out.set(mes, m);
    return m;
  };
  for (const l of pagoBanco) del(l.date).pagos.banco += l.credit;
  for (const l of gastoBancario) del(l.date).pagos.banco += l.debit;
  for (const l of pagoEfectivo) del(l.date).pagos.efectivo += l.credit;
  for (const c of pagoCheque) del(c.payment_date).pagos.cheque += c.amount;
  for (const l of cobroEfectivo) del(l.date).cobros.efectivo += l.debit;
  for (const l of cobroBanco) {
    if (l.move_id && prestamos.has(l.move_id[0])) del(l.date).prestamos += l.debit;
    else del(l.date).cobros.banco += l.debit;
  }
  for (const c of cobroCheque) del(c.payment_date).cobros.cheque += c.amount;
  return out;
}
