import { readGroup, searchReadAll } from './client';
import type { OdooDomain, OdooDomainLeaf } from './types';
import { getEmpresasFinanzasIds, type EmpresaFinanzas } from './reference';
import { getHistoricalUsdArsRates } from './fx-historical';
import { getFacturacionTotalPesosMensual } from './facturacion-gerencia';
import { getArgentinaTodayIso } from './oee';
import { withTtlCache } from '@/lib/cache';
import { getBadlarMensual } from '@/lib/bcra';
import { nombreTermino, plazoDelTermino } from './plazos';

/**
 * Finanzas > Números: los objetivos del área Finanzas ("Objetivos Área Finanzas", cuadro de mando de Anto), armados en vivo
 * desde Odoo. Es el port del módulo Financiamiento + DSO de su proyecto (weekflow-moneyhub): mismas cuentas y mismas
 * fórmulas, pero en vez de planillas importadas lee los apuntes contables, los cheques vendidos y los recibos de Odoo.
 * Solo lectura.
 *
 *  1. Costo financiero (% de ventas): saldo de las cuentas de "Banco" + Descuentos concedidos + Diferencia de cambio
 *     ÷ facturación del mes. Meta 3,5% o menos.
 *  2. Tasa efectiva de venta de valores vs BADLAR: Debe de 4.2.0.50.002 × 365 ÷ Σ(monto del cheque × días entre la
 *     venta y la fecha de pago), por mes de venta.
 *  3. Costo de financiar a los clientes: tasa del punto 2 ÷ 365 × DSO efectivo (días entre la factura y el día en
 *     que la plata está disponible: fecha de pago de cada cheque del recibo, o la fecha del recibo para el resto).
 *  4. Proveedores: TNA implícita del dólar a 60 días contra la tasa de venta de valores, la diferencia de cambio en $ y,
 *     por cada factura en dólares pagada, cuánto se perdió (o se ahorró) por no pagarla de contado.
 */

/** Cuentas que entran en el costo financiero, agrupadas como en el proyecto de Anto (el código es estable; el nombre puede cambiar). */
export const CUENTAS_FINANCIERAS: { codigo: string; nombre: string; grupo: GrupoCosto }[] = [
  { codigo: '4.2.0.50.002', nombre: 'Intereses por descuento', grupo: 'banco' },
  { codigo: '4.2.0.50.001', nombre: 'Intereses por préstamos', grupo: 'banco' },
  { codigo: '4.2.0.50.003', nombre: 'Intereses y recargo impositivo', grupo: 'banco' },
  { codigo: '4.2.0.50.004', nombre: 'Débitos y comisiones bancarias', grupo: 'banco' },
  { codigo: '4.2.0.50.007', nombre: 'Imp. débitos y créditos (transacciones financieras)', grupo: 'banco' },
  { codigo: '4.2.0.50.008', nombre: 'Imp. transacciones no recuperable', grupo: 'banco' },
  { codigo: '4.2.0.50.011', nombre: 'Descuentos concedidos', grupo: 'clientes' },
  { codigo: '4.2.0.50.009', nombre: 'Diferencia de cambio', grupo: 'proveedores' },
  // Ingreso: su saldo es negativo, así que resta del costo. Es el interés que se le cobra al cliente.
  { codigo: '4.1.0.20.006', nombre: 'Intereses a clientes (resta)', grupo: 'clientes' },
];
export type GrupoCosto = 'banco' | 'clientes' | 'proveedores';
const COD_INTERESES_DESCUENTO = '4.2.0.50.002';
const COD_DIFERENCIA_CAMBIO = '4.2.0.50.009';

/** Meta del objetivo 1 (cuadro de mando de Finanzas): el costo financiero no debe pasar el 3,5% de las ventas. */
export const META_COSTO_FINANCIERO = 3.5;

/**
 * 2025 no se puede leer de Odoo (arrancó en abril de 2025 con saldos de apertura y en diciembre está el asiento de
 * cierre): son los valores de 2025 que Anto tiene fijos en su proyecto (FinanciamientoTab.tsx), con las ventas
 * implícitas que ella deriva del % que se informaba antes. Solo se usan para la línea de comparación "año anterior".
 */
const V2025 = {
  interesesDescuento: [4582120.73, 16183932.56, 12739510.14, 11538418.4, 14535501.8, 37590073.07, 31119310.86, 53790219.22, 61071978.04, 37650164.88, 25612246.41, 28880231.56],
  descuentosConcedidos: [7892394.34, 9682681.4, 9621743.54, 12081510.27, 8421193.69, 9274162.48, 22575515.78, 18100667.69, 15361033.51, 17191546.86, 13495279.74, 10199186.34],
  diferenciaCambio: [7781163.15, 5078554.1, 2115820.69, 3865899.71, 16017778.42, 18256241.88, 33621867.96, 25017463.81, 49698091.14, 26633813.53, 11656808.0, 15466326.33],
  bancoExtra: [
    [3191611.75, 2526412.96, 1936075.88, 1862137.82, 2770477.34, 3837042.32, 4005624.03, 4826348.83],
    [2524333.08, 2725174.52, 1910133.65, 2143731.68, 5931579.95, 7423843.85, 7211625.6, 7437217.37],
    [5125161.1, 5532930.1, 3881149.58, 4352424.95, 2921525.18, 3656520.09, 3551994.77, 3663107.11],
    [16785887.53, 15133980.67, 12313588.82, 12094547.23, 8769806.06, 10068248.93, 13747720.05, 15559679.7],
    [1289664.08, 1865122.02, 875507.82, 1450076.32, 131230.76, 393151.4, 3406.72, 2829327.74],
  ],
  pctLegacy: [1.84, 2.96, 2.22, 1.67, 2.38, 3.54, 4.59, 4.91, 6.61, 4.67, 3.47, 3.98],
};
function pctCosto2025(): (number | null)[] {
  return Array.from({ length: 12 }, (_, i) => {
    const legacy = V2025.interesesDescuento[i]! + V2025.descuentosConcedidos[i]! + V2025.diferenciaCambio[i]!;
    const ventas = (legacy / V2025.pctLegacy[i]!) * 100;
    const banco = V2025.interesesDescuento[i]! + V2025.bancoExtra.reduce((a, arr) => a + (arr[i] ?? 0), 0);
    const total = banco + V2025.descuentosConcedidos[i]! + V2025.diferenciaCambio[i]!;
    return ventas > 0 ? (total / ventas) * 100 : null;
  });
}

export interface CuentaMes {
  codigo: string;
  nombre: string;
  grupo: GrupoCosto;
  monto: number;
}

export interface ClienteDso {
  cliente: string;
  cobrado: number;
  /** Σ monto × días, para poder promediar ponderado. */
  diasComercial: number;
  diasEfectivo: number;
  /** Solo de lo imputado a facturas con término de pago legible: Σ monto × plazo pactado, monto, y Σ monto × días efectivos (misma base, para compararlos). */
  diasPlazo: number;
  montoPlazo: number;
  diasEfectivoPlazo: number;
}

/** DSO de un término de pago (agrupado por plazo pactado: 30, 60, 90, 120 días…), en un mes. */
export interface TerminoDso {
  /** Plazo pactado en días (promedio de las cuotas del término). */
  plazo: number;
  /** Nombre del término más usado dentro del grupo (sin "(copia)"). */
  nombre: string;
  cobrado: number;
  diasEfectivo: number;
  /** Monto cobrado que llegó dentro del plazo pactado (días efectivos ≤ plazo). */
  enPlazo: number;
}

export interface MesNumeros {
  mes: string; // yyyy-MM
  /** Mes futuro (sin datos) — el resto de los campos van en 0/null. */
  futuro: boolean;
  enCurso: boolean;
  // 1. Costo financiero
  costo: { total: number; banco: number; clientes: number; proveedores: number; cuentas: CuentaMes[] };
  ventas: number;
  pctCosto: number | null;
  pctCostoAnioAnterior: number | null;
  // 2. Venta de valores
  vv: { cheques: number; volumen: number; volumenDias: number; costo: number; plazo: number | null; tasa: number | null; excluidos: number };
  badlar: number | null;
  // 3. Costo de financiar a los clientes
  /** plazo: plazo pactado (nombre del término de pago de la factura), ponderado por lo imputado. Se compara con efectivoPlazo (DSO efectivo de esas mismas facturas). */
  dso: {
    cobrado: number;
    diasComercial: number;
    diasEfectivo: number;
    comercial: number | null;
    efectivo: number | null;
    excluidos: number;
    diasPlazo: number;
    montoPlazo: number;
    diasEfectivoPlazo: number;
    enPlazo: number;
    plazo: number | null;
    efectivoPlazo: number | null;
  };
  costoClientes: number | null;
  // 4. Proveedores
  difCambio: number;
  dolar: { fecha: string | null; cotizacion: number | null; fechaBase: string | null; cotizacionBase: number | null; tna60: number | null };
}

/** Un pago de una factura de proveedor en dólares, comparado con haberla pagado el día de la factura. */
export interface PagoUsd {
  proveedor: string;
  factura: string;
  fechaFactura: string;
  fechaPago: string;
  dias: number;
  usd: number;
  /** Pesos que salía de contado (dólar de la factura). */
  contado: number;
  /** Pesos que costó (dólar del día del pago). */
  aPlazo: number;
  /** Lo que habría costado adelantar la plata: contado × tasa de venta de valores × días ÷ 365. null sin tasa. */
  costoAdelantar: number | null;
  /** aPlazo − contado − costoAdelantar. Positivo: se perdió por no pagar de contado. */
  perdida: number | null;
}

export interface NumerosFinanzas {
  year: number;
  hoy: string;
  meses: MesNumeros[];
  /** Detalle del DSO por cliente, por mes (clave yyyy-MM). */
  clientes: Record<string, ClienteDso[]>;
  /** DSO por término de pago (plazo pactado), por mes (clave yyyy-MM). */
  terminos: Record<string, TerminoDso[]>;
  empresa: EmpresaFinanzas;
  pagosUsd: PagoUsd[];
  badlarDisponible: boolean;
  metaCostoFinanciero: number;
}

type M2O = [number, string] | false;
const dias = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const NO_CIERRE: OdooDomainLeaf = ['move_id.ref', 'not ilike', 'cierre de resultado'];

/** Saldo (debe − haber) por cuenta y mes, de las dos empresas, sin el asiento de cierre de ejercicio. */
async function saldosPorCuentaMes(desde: string, hasta: string, companyIds: number[]) {
  const rows = await readGroup({
    model: 'account.move.line',
    domain: [
      ['account_id.code', 'in', CUENTAS_FINANCIERAS.map((c) => c.codigo)],
      ['parent_state', '=', 'posted'],
      ['company_id', 'in', companyIds],
      ['date', '>=', desde],
      ['date', '<', hasta],
      NO_CIERRE,
    ],
    fields: ['debit:sum', 'balance:sum'],
    groupBy: ['account_id', 'date:month'],
  });
  const ids = [...new Set(rows.map((r) => (r.account_id as M2O) && (r.account_id as [number, string])[0]).filter(Boolean))] as number[];
  const cuentas = ids.length ? await searchReadAll<{ id: number; code: string }>({ model: 'account.account', domain: [['id', 'in', ids]], fields: ['code'] }) : [];
  const codigoDe = new Map(cuentas.map((c) => [c.id, c.code]));
  const saldo = new Map<string, number>(); // `${mes}|${codigo}`
  const debe = new Map<string, number>();
  for (const r of rows) {
    const desdeMes = r.__range?.['date:month']?.from;
    const mes = desdeMes ? desdeMes.slice(0, 7) : null;
    const acc = r.account_id as M2O;
    const codigo = acc ? codigoDe.get(acc[0]) : undefined;
    if (!mes || !codigo) continue;
    const k = `${mes}|${codigo}`;
    saldo.set(k, (saldo.get(k) ?? 0) + Number(r.balance ?? 0));
    debe.set(k, (debe.get(k) ?? 0) + Number(r.debit ?? 0));
  }
  return { saldo, debe };
}

/** Cheques de terceros vendidos (venta de valores), por mes de venta: volumen y Σ monto × días hasta la fecha de pago. */
async function chequesVendidos(desde: string, hasta: string, companyIds: number[]) {
  const rows = await searchReadAll<{ amount: number; payment_date: string | false; sold_date: string | false }>({
    model: 'account.third.check',
    domain: [
      ['state', '=', 'sold'],
      ['company_id', 'in', companyIds],
      ['sold_date', '>=', desde],
      ['sold_date', '<', hasta],
    ],
    fields: ['amount', 'payment_date', 'sold_date'],
  });
  const porMes = new Map<string, { cheques: number; volumen: number; volumenDias: number; excluidos: number }>();
  for (const c of rows) {
    if (!c.sold_date || !c.payment_date) continue;
    const mes = c.sold_date.slice(0, 7);
    const v = porMes.get(mes) ?? { cheques: 0, volumen: 0, volumenDias: 0, excluidos: 0 };
    const d = dias(c.payment_date) - dias(c.sold_date);
    // Como en el proyecto de Anto: si la fecha de pago es anterior a la venta, el cheque no entra ni al volumen ni al plazo.
    if (d < 0) v.excluidos += 1;
    else {
      v.cheques += 1;
      v.volumen += c.amount;
      v.volumenDias += c.amount * d;
    }
    porMes.set(mes, v);
  }
  return porMes;
}

/**
 * DSO por recibo de las empresas elegidas (el cuadro de Anto usa solo Frontera Living S.A): para cada factura imputada, días entre la factura y el recibo (comercial) y entre la factura y la
 * disponibilidad del recibo (efectivo = promedio ponderado de la fecha de pago de sus cheques, y la fecha del recibo
 * para la parte que no es cheque). Se agrupa por mes del recibo, como en el proyecto de Anto.
 */
async function dsoPorMes(desde: string, hasta: string, companyIds: number[]) {
  const dominioPago: OdooDomain = [
    ['payment_id.payment_type', '=', 'inbound'],
    ['payment_id.partner_type', '=', 'customer'],
    ['payment_id.state', '=', 'posted'],
    ['payment_id.company_id', 'in', companyIds],
    ['payment_id.date', '>=', desde],
    ['payment_id.date', '<', hasta],
  ];
  const [pagos, imputaciones, cheques] = await Promise.all([
    searchReadAll<{ id: number; date: string; amount: number; partner_id: M2O }>({
      model: 'account.payment',
      domain: [
        ['payment_type', '=', 'inbound'],
        ['partner_type', '=', 'customer'],
        ['state', '=', 'posted'],
        ['company_id', 'in', companyIds],
        ['date', '>=', desde],
        ['date', '<', hasta],
      ],
      fields: ['date', 'amount', 'partner_id'],
    }),
    searchReadAll<{ payment_id: M2O; move_id: M2O; invoice_date: string | false; amount: number }>({
      model: 'payment.imputation.move',
      domain: dominioPago,
      fields: ['payment_id', 'move_id', 'invoice_date', 'amount'],
    }),
    searchReadAll<{ payment_id: M2O; amount: number; payment_date: string | false }>({
      model: 'account.third.check',
      domain: dominioPago,
      fields: ['payment_id', 'amount', 'payment_date'],
    }),
  ]);

  // Plazo pactado de cada factura: sale del nombre de su término de pago (ver plazos.ts).
  const facturaIds = [...new Set(imputaciones.map((i) => (i.move_id ? i.move_id[0] : 0)).filter(Boolean))];
  const facturas = facturaIds.length
    ? await searchReadAll<{ id: number; invoice_payment_term_id: M2O }>({ model: 'account.move', domain: [['id', 'in', facturaIds]], fields: ['invoice_payment_term_id'] })
    : [];
  const terminoDe = new Map(facturas.map((f) => [f.id, f.invoice_payment_term_id ? f.invoice_payment_term_id[1] : null]));

  const chequesDe = new Map<number, { amount: number; payment_date: string | false }[]>();
  for (const c of cheques) {
    if (!c.payment_id) continue;
    const l = chequesDe.get(c.payment_id[0]) ?? [];
    l.push(c);
    chequesDe.set(c.payment_id[0], l);
  }
  const pagoPorId = new Map(pagos.map((p) => [p.id, p]));
  const disponibilidad = new Map<number, number>();
  for (const p of pagos) {
    let monto = 0;
    let ponderado = 0;
    for (const c of chequesDe.get(p.id) ?? []) {
      if (!c.payment_date || c.amount <= 0) continue;
      monto += c.amount;
      ponderado += c.amount * dias(c.payment_date);
    }
    const resto = Math.max(0, p.amount - monto);
    monto += resto;
    ponderado += resto * dias(p.date);
    if (monto > 0) disponibilidad.set(p.id, ponderado / monto);
  }

  const porMes = new Map<string, { cobrado: number; diasComercial: number; diasEfectivo: number; excluidos: number; diasPlazo: number; montoPlazo: number; diasEfectivoPlazo: number; enPlazo: number }>();
  const clientes = new Map<string, Map<string, ClienteDso>>();
  const terminos = new Map<string, Map<string, TerminoDso & { nombres: Map<string, number> }>>();
  for (const i of imputaciones) {
    if (!i.payment_id || !i.invoice_date || i.amount <= 0) continue;
    const pago = pagoPorId.get(i.payment_id[0]);
    const dispo = pago ? disponibilidad.get(pago.id) : undefined;
    if (!pago || dispo === undefined) continue;
    const mes = pago.date.slice(0, 7);
    const v = porMes.get(mes) ?? { cobrado: 0, diasComercial: 0, diasEfectivo: 0, excluidos: 0, diasPlazo: 0, montoPlazo: 0, diasEfectivoPlazo: 0, enPlazo: 0 };
    const efectivo = dispo - dias(i.invoice_date);
    const comercial = dias(pago.date) - dias(i.invoice_date);
    // Factura posterior al cobro (anticipos imputados después): como en el proyecto de Anto, no entra.
    if (efectivo < 0 || comercial < 0) {
      v.excluidos += 1;
      porMes.set(mes, v);
      continue;
    }
    v.cobrado += i.amount;
    v.diasComercial += i.amount * comercial;
    v.diasEfectivo += i.amount * efectivo;
    porMes.set(mes, v);

    const nombre = pago.partner_id ? pago.partner_id[1] : 'Sin cliente';
    const delMes = clientes.get(mes) ?? new Map<string, ClienteDso>();
    const c = delMes.get(nombre) ?? { cliente: nombre, cobrado: 0, diasComercial: 0, diasEfectivo: 0, diasPlazo: 0, montoPlazo: 0, diasEfectivoPlazo: 0 };
    c.cobrado += i.amount;
    c.diasComercial += i.amount * comercial;
    c.diasEfectivo += i.amount * efectivo;
    const termino = i.move_id ? terminoDe.get(i.move_id[0]) : null;
    const plazo = plazoDelTermino(termino);
    if (termino && plazo !== null) {
      c.diasPlazo += i.amount * plazo;
      c.montoPlazo += i.amount;
      c.diasEfectivoPlazo += i.amount * efectivo;
      v.diasPlazo += i.amount * plazo;
      v.montoPlazo += i.amount;
      v.diasEfectivoPlazo += i.amount * efectivo;
      const dentro = efectivo <= plazo;
      if (dentro) v.enPlazo += i.amount;
      const grupos = terminos.get(mes) ?? new Map<string, TerminoDso & { nombres: Map<string, number> }>();
      const clave = plazo.toFixed(1);
      const t = grupos.get(clave) ?? { plazo, nombre: '', cobrado: 0, diasEfectivo: 0, enPlazo: 0, nombres: new Map<string, number>() };
      t.cobrado += i.amount;
      t.diasEfectivo += i.amount * efectivo;
      if (dentro) t.enPlazo += i.amount;
      const limpio = nombreTermino(termino);
      t.nombres.set(limpio, (t.nombres.get(limpio) ?? 0) + i.amount);
      grupos.set(clave, t);
      terminos.set(mes, grupos);
    }
    delMes.set(nombre, c);
    clientes.set(mes, delMes);
  }
  const clientesObj: Record<string, ClienteDso[]> = {};
  for (const [mes, m] of clientes) clientesObj[mes] = [...m.values()].sort((a, b) => b.cobrado - a.cobrado);
  const terminosObj: Record<string, TerminoDso[]> = {};
  for (const [mes, m] of terminos) {
    terminosObj[mes] = [...m.values()]
      .map(({ nombres, ...t }) => ({ ...t, nombre: [...nombres.entries()].sort((a, b) => b[1] - a[1])[0]![0] }))
      .sort((a, b) => a.plazo - b.plazo);
  }
  return { porMes, clientes: clientesObj, terminos: terminosObj };
}

/**
 * Pagos de las facturas de proveedor en dólares del año. En Odoo el pago se registra al dólar de la factura y la
 * diferencia la factura después el proveedor con una nota de débito, así que lo pagado se valúa al dólar del día del pago.
 */
async function pagosEnDolares(desde: string, hasta: string, companyIds: number[]) {
  const facturas = await searchReadAll<{ id: number; name: string; partner_id: M2O; invoice_date: string; amount_total: number; amount_total_signed: number }>({
    model: 'account.move',
    domain: [
      ['move_type', '=', 'in_invoice'],
      ['state', '=', 'posted'],
      ['company_id', 'in', companyIds],
      ['currency_id.name', '=', 'USD'],
      ['invoice_date', '>=', desde],
      ['invoice_date', '<', hasta],
    ],
    fields: ['name', 'partner_id', 'invoice_date', 'amount_total', 'amount_total_signed'],
  });
  if (!facturas.length) return [];
  const lineas = await searchReadAll<{ id: number; move_id: M2O }>({
    model: 'account.move.line',
    domain: [['move_id', 'in', facturas.map((f) => f.id)], ['account_id.account_type', '=', 'liability_payable']],
    fields: ['move_id'],
  });
  const conciliaciones = lineas.length
    ? await searchReadAll<{ credit_move_id: [number, string]; debit_move_id: [number, string]; credit_amount_currency: number }>({
        model: 'account.partial.reconcile',
        domain: [['credit_move_id', 'in', lineas.map((l) => l.id)]],
        fields: ['credit_move_id', 'debit_move_id', 'credit_amount_currency'],
      })
    : [];
  const lineasPago = conciliaciones.length
    ? await searchReadAll<{ id: number; payment_id: M2O; date: string }>({
        model: 'account.move.line',
        domain: [['id', 'in', conciliaciones.map((c) => c.debit_move_id[0])]],
        fields: ['payment_id', 'date'],
      })
    : [];
  // Sin payment_id son notas de crédito u otros ajustes, no plata que salió.
  const fechaPago = new Map(lineasPago.filter((l) => l.payment_id).map((l) => [l.id, l.date]));
  const facturaDeLinea = new Map(lineas.map((l) => [l.id, l.move_id ? l.move_id[0] : 0]));
  const facturaPorId = new Map(facturas.map((f) => [f.id, f]));
  const cotizaciones = await getHistoricalUsdArsRates([...new Set(fechaPago.values())]);

  return conciliaciones.flatMap((c) => {
    const f = facturaPorId.get(facturaDeLinea.get(c.credit_move_id[0]) ?? 0);
    const fecha = fechaPago.get(c.debit_move_id[0]);
    const cotizacion = fecha ? cotizaciones.get(fecha) : undefined;
    if (!f || !fecha || !cotizacion || !f.amount_total) return [];
    const usd = c.credit_amount_currency;
    const contado = usd * (Math.abs(f.amount_total_signed) / f.amount_total);
    const d = Math.max(0, dias(fecha) - dias(f.invoice_date));
    return [{ proveedor: f.partner_id ? f.partner_id[1] : 'Sin proveedor', factura: f.name, fechaFactura: f.invoice_date, fechaPago: fecha, dias: d, usd, contado, aPlazo: d > 0 ? usd * cotizacion : contado }];
  });
}

/** Facturación del año anterior al pedido (sin IVA, neta de NC, criterio de Gerencia) y su costo, para la línea de comparación. */
async function pctCostoAnio(year: number, empresa: EmpresaFinanzas, companyIds: number[]): Promise<(number | null)[]> {
  // Los valores fijos de 2025 son de las dos empresas juntas: con una sola no hay contra qué comparar.
  if (year <= 2025) return year === 2025 && empresa === 'ambas' ? pctCosto2025() : Array(12).fill(null);
  const [{ saldo }, ventas] = await Promise.all([saldosPorCuentaMes(`${year}-01-01`, `${year + 1}-01-01`, companyIds), getFacturacionTotalPesosMensual(year, companyIds)]);
  return Array.from({ length: 12 }, (_, i) => {
    const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
    const total = CUENTAS_FINANCIERAS.reduce((a, c) => a + (saldo.get(`${mes}|${c.codigo}`) ?? 0), 0);
    const v = ventas[i] ?? 0;
    return v > 0 ? (total / v) * 100 : null;
  });
}

const ultimoDiaDelMes = (year: number, mesIdx: number) => new Date(Date.UTC(year, mesIdx + 1, 0)).toISOString().slice(0, 10);
const restarDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export async function getNumerosFinanzas(year: number, empresa: EmpresaFinanzas = 'ambas'): Promise<NumerosFinanzas> {
  return withTtlCache(`finanzas-numeros:${year}:${empresa}`, 10 * 60 * 1000, () => calcular(year, empresa));
}

async function calcular(year: number, empresa: EmpresaFinanzas): Promise<NumerosFinanzas> {
  const hoy = getArgentinaTodayIso();
  const mesHoy = hoy.slice(0, 7);
  const desde = `${year}-01-01`;
  const hasta = `${year + 1}-01-01`;
  const companyIds = await getEmpresasFinanzasIds(empresa);

  // Fechas del dólar: fin de cada mes (o hoy, si es el mes en curso) y 60 días antes.
  const fechasDolar: { fin: string; base: string }[] = Array.from({ length: 12 }, (_, i) => {
    const fin = ultimoDiaDelMes(year, i) > hoy ? hoy : ultimoDiaDelMes(year, i);
    return { fin, base: restarDias(fin, 60) };
  });

  const [saldos, ventas, anterior, vendidos, dso, badlar, dolar, usd] = await Promise.all([
    saldosPorCuentaMes(desde, hasta, companyIds),
    getFacturacionTotalPesosMensual(year, companyIds),
    pctCostoAnio(year - 1, empresa, companyIds),
    chequesVendidos(desde, hasta, companyIds),
    dsoPorMes(desde, hasta, companyIds),
    getBadlarMensual(desde, hoy < hasta ? hoy : restarDias(hasta, 1)).catch((e) => {
      console.error('[bcra] BADLAR', e);
      return null;
    }),
    getHistoricalUsdArsRates(fechasDolar.filter((f) => f.base <= hoy).flatMap((f) => [f.fin, f.base])),
    pagosEnDolares(desde, hasta, companyIds),
  ]);

  const meses: MesNumeros[] = Array.from({ length: 12 }, (_, i) => {
    const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
    const futuro = mes > mesHoy;
    const cuentas: CuentaMes[] = CUENTAS_FINANCIERAS.map((c) => ({ ...c, monto: saldos.saldo.get(`${mes}|${c.codigo}`) ?? 0 }));
    const sumaGrupo = (g: GrupoCosto) => cuentas.filter((c) => c.grupo === g).reduce((a, c) => a + c.monto, 0);
    const total = cuentas.reduce((a, c) => a + c.monto, 0);
    const venta = ventas[i] ?? 0;

    const ch = vendidos.get(mes) ?? { cheques: 0, volumen: 0, volumenDias: 0, excluidos: 0 };
    const costoVv = saldos.debe.get(`${mes}|${COD_INTERESES_DESCUENTO}`) ?? 0;
    const tasa = costoVv > 0 && ch.volumenDias > 0 ? (costoVv * 365) / ch.volumenDias : null;

    const d = dso.porMes.get(mes) ?? { cobrado: 0, diasComercial: 0, diasEfectivo: 0, excluidos: 0, diasPlazo: 0, montoPlazo: 0, diasEfectivoPlazo: 0, enPlazo: 0 };
    const dsoEfectivo = d.cobrado > 0 ? d.diasEfectivo / d.cobrado : null;

    const f = fechasDolar[i]!;
    const cot = futuro ? undefined : dolar.get(f.fin);
    const cotBase = futuro ? undefined : dolar.get(f.base);
    const tna60 = cot && cotBase ? ((cot - cotBase) / cotBase) * (365 / 60) : null;

    return {
      mes,
      futuro,
      enCurso: mes === mesHoy,
      costo: { total, banco: sumaGrupo('banco'), clientes: sumaGrupo('clientes'), proveedores: sumaGrupo('proveedores'), cuentas },
      ventas: venta,
      pctCosto: !futuro && venta > 0 ? (total / venta) * 100 : null,
      pctCostoAnioAnterior: anterior[i] ?? null,
      vv: { ...ch, costo: costoVv, plazo: ch.volumen > 0 ? ch.volumenDias / ch.volumen : null, tasa },
      badlar: badlar?.get(mes) ?? null,
      dso: {
        cobrado: d.cobrado,
        diasComercial: d.diasComercial,
        diasEfectivo: d.diasEfectivo,
        comercial: d.cobrado > 0 ? d.diasComercial / d.cobrado : null,
        efectivo: dsoEfectivo,
        excluidos: d.excluidos,
        diasPlazo: d.diasPlazo,
        montoPlazo: d.montoPlazo,
        diasEfectivoPlazo: d.diasEfectivoPlazo,
        enPlazo: d.enPlazo,
        plazo: d.montoPlazo > 0 ? d.diasPlazo / d.montoPlazo : null,
        efectivoPlazo: d.montoPlazo > 0 ? d.diasEfectivoPlazo / d.montoPlazo : null,
      },
      costoClientes: tasa !== null && dsoEfectivo !== null ? (tasa / 365) * dsoEfectivo : null,
      difCambio: saldos.saldo.get(`${mes}|${COD_DIFERENCIA_CAMBIO}`) ?? 0,
      dolar: { fecha: cot ? f.fin : null, cotizacion: cot ?? null, fechaBase: cotBase ? f.base : null, cotizacionBase: cotBase ?? null, tna60 },
    };
  });

  // El costo de adelantar usa la tasa de venta de valores del mes de la factura; si ese mes no tiene, la del año.
  const conTasa = meses.filter((m) => m.vv.tasa !== null);
  const volumenDias = conTasa.reduce((a, m) => a + m.vv.volumenDias, 0);
  const tasaAnio = volumenDias > 0 ? (conTasa.reduce((a, m) => a + m.vv.costo, 0) * 365) / volumenDias : null;
  const tasaDe = new Map(meses.map((m) => [m.mes, m.vv.tasa]));
  const pagosUsd: PagoUsd[] = usd
    .map((p) => {
      const t = tasaDe.get(p.fechaFactura.slice(0, 7)) ?? tasaAnio;
      const costoAdelantar = t === null ? null : (p.contado * t * p.dias) / 365;
      return { ...p, costoAdelantar, perdida: costoAdelantar === null ? null : p.aPlazo - p.contado - costoAdelantar };
    })
    .sort((a, b) => (b.perdida ?? 0) - (a.perdida ?? 0));

  return { year, hoy, empresa, pagosUsd, meses, clientes: dso.clientes, terminos: dso.terminos, badlarDisponible: badlar !== null, metaCostoFinanciero: META_COSTO_FINANCIERO };
}
