import { readGroup, searchReadAll } from './client';
import type { OdooDomain, OdooReadGroupResult } from './types';
import { getFronteraCompany } from './reference';
import { getArgentinaTodayIso } from './oee';
import { getNumerosFinanzas, type ClienteDso } from './finanzas-numeros';
import { withTtlCache } from '@/lib/cache';
import { leerEstadoPresupuestoMp } from '@/lib/supabase/presupuesto-mp-estado';
import snapshotMp from '@/data/presupuesto-mp.json';

/**
 * Finanzas > Liquidez y cumplimiento: la segunda columna de "Objetivos Área Finanzas 2027" (cuadro de Anto), en vivo
 * desde Odoo. Solo lectura. Frontera Living S.A (la empresa Presupuesto queda afuera, como en Números).
 *
 *  2.1 Precisión del cash flow: lo previsto para el mes (facturas de clientes y de proveedores que vencen en el mes)
 *      contra lo cobrado y pagado de verdad (recibos y órdenes de pago). Precisión = 100 − |real − previsto| ÷ previsto.
 *  2.2 Financiación no planificada: lo pagado de las órdenes de compra marcadas como urgentes (x_studio_urgencia = Sí),
 *      por fecha del pago, contra el total pagado a proveedores en el mes.
 *  2.3 Cobertura de liquidez: activo corriente ÷ pasivo corriente al cierre de cada mes (tipos de cuenta de Odoo).
 *  2.4 Fondo ocioso promedio: saldo diario promedio del libro mayor de la cuenta comitente (excedente colocado).
 *  2.5 Cumplimiento del presupuesto de compra de materia prima: presupuestado ÷ real × 100, de los meses medidos en
 *      Compras > Presupuesto y cumplimiento MP (julio a septiembre retrospectivo, desde octubre contra la versión aprobada).
 *  2.6 Cumplimiento de plazos acordados: plazo acordado (vencimiento − fecha de la factura) contra DSO efectivo, de los
 *      mismos recibos que usa Números.
 */

type M2O = [number, string] | false;

/**
 * Cuentas que forman el fondo ocioso: la plata excedente que se coloca (diario "SyC INVERSIONES", cuenta comitente).
 * Las cuentas de bancos no sirven para esto: en Odoo terminan cada mes casi en cero (debe ≈ haber) y "Cash" acumula
 * pagos en efectivo sin su contrapartida (saldo negativo), así que su mayor no refleja la plata parada.
 */
export const CUENTAS_FONDO_OCIOSO: { codigo: string; nombre: string }[] = [{ codigo: '1.1.0.10.018', nombre: 'Cuenta comitente y mercado de valores (SyC Inversiones)' }];

/** Tipos de cuenta de Odoo que forman el activo y el pasivo corriente. */
const TIPOS_ACTIVO_CORRIENTE = ['asset_cash', 'asset_receivable', 'asset_current', 'asset_prepayments'] as const;
const TIPOS_PASIVO_CORRIENTE = ['liability_payable', 'liability_current', 'liability_credit_card'] as const;
export const NOMBRE_TIPO: Record<string, string> = {
  asset_cash: 'Caja y bancos',
  asset_receivable: 'Créditos por ventas',
  asset_current: 'Otros activos corrientes (incluye bienes de cambio)',
  asset_prepayments: 'Pagos anticipados',
  liability_payable: 'Deudas comerciales',
  liability_current: 'Otros pasivos corrientes',
  liability_credit_card: 'Tarjetas de crédito',
};

export interface CompraUrgentePagada {
  orden: string;
  proveedor: string;
  fecha: string;
  motivo: string;
  comprado: number;
  pagado: number;
  /** Pagos imputados a las facturas de la orden: fecha y monto en pesos. */
  pagos: { fecha: string; monto: number }[];
}

export interface MesLiquidez {
  mes: string; // yyyy-MM
  futuro: boolean;
  enCurso: boolean;
  // 2.1
  cobrosPrevistos: number;
  cobrosReales: number;
  pagosPrevistos: number;
  pagosReales: number;
  precision: number | null;
  // 2.2
  pagadoUrgente: number;
  compradoUrgente: number;
  // 2.3
  activoCorriente: number;
  pasivoCorriente: number;
  coeficiente: number | null;
  porTipo: { tipo: string; nombre: string; saldo: number }[];
  // 2.4
  fondoOcioso: number | null;
  diasFondo: number;
  fondoPorCuenta: { codigo: string; nombre: string; promedio: number }[];
  // 2.6
  plazoAcordado: number | null;
  dsoEfectivo: number | null;
  cobradoDso: number;
  diasPlazo: number;
  montoPlazo: number;
  diasEfectivo: number;
}

export interface MesPresupuestoMp {
  mes: string; // yyyy-MM
  tipo: 'retro' | 'cerrado';
  version: string | null;
  presupuestado: number;
  real: number;
  categorias: { categoria: string; presupuestado: number; real: number }[];
}

export interface LiquidezFinanzas {
  year: number;
  hoy: string;
  meses: MesLiquidez[];
  urgentes: CompraUrgentePagada[];
  presupuestoMp: MesPresupuestoMp[];
  presupuestoMpOrigen: 'publicado' | 'foto';
  clientesDso: Record<string, ClienteDso[]>;
  cuentasFondo: { codigo: string; nombre: string }[];
}

const mesDeGrupo = (r: OdooReadGroupResult, campo: string): string | null => {
  const desde = r.__range?.[campo]?.from;
  return desde ? desde.slice(0, 7) : null;
};

/** Σ de un campo por mes (clave yyyy-MM) de un read_group agrupado por `${campo}:month`. */
async function sumaPorMes(model: string, domain: OdooDomain, campoFecha: string, campoMonto: string): Promise<Map<string, number>> {
  const rows = await readGroup({ model, domain, fields: [`${campoMonto}:sum`], groupBy: [`${campoFecha}:month`] });
  const out = new Map<string, number>();
  for (const r of rows) {
    const mes = mesDeGrupo(r, `${campoFecha}:month`);
    if (mes) out.set(mes, (out.get(mes) ?? 0) + Number(r[campoMonto] ?? 0));
  }
  return out;
}

/** 2.1 — vencimientos del mes (previsto) y recibos / órdenes de pago del mes (real), en pesos. */
async function previstoVsReal(desde: string, hasta: string, companyId: number) {
  const facturas = (tipos: string[]): OdooDomain => [
    ['move_type', 'in', tipos],
    ['state', '=', 'posted'],
    ['company_id', '=', companyId],
    ['invoice_date_due', '>=', desde],
    ['invoice_date_due', '<', hasta],
  ];
  const pagos = (tipo: string, socio: string): OdooDomain => [
    ['payment_type', '=', tipo],
    ['partner_type', '=', socio],
    ['state', '=', 'posted'],
    ['company_id', '=', companyId],
    ['date', '>=', desde],
    ['date', '<', hasta],
  ];
  const [cobrosPrev, pagosPrev, cobrosReal, pagosReal] = await Promise.all([
    sumaPorMes('account.move', facturas(['out_invoice', 'out_refund']), 'invoice_date_due', 'amount_total_signed'),
    sumaPorMes('account.move', facturas(['in_invoice', 'in_refund']), 'invoice_date_due', 'amount_total_signed'),
    sumaPorMes('account.payment', pagos('inbound', 'customer'), 'date', 'amount_company_currency_signed'),
    sumaPorMes('account.payment', pagos('outbound', 'supplier'), 'date', 'amount_company_currency_signed'),
  ]);
  return { cobrosPrev, pagosPrev, cobrosReal, pagosReal };
}

/** 2.2 — órdenes de compra urgentes (todas las fechas) y lo pagado de sus facturas, por fecha de la conciliación. */
async function comprasUrgentes(companyId: number) {
  const ordenes = await searchReadAll<{ id: number; name: string; date_order: string | false; amount_total: number; currency_rate: number; partner_id: M2O; x_studio_motivo: string | false; invoice_ids: number[] }>({
    model: 'purchase.order',
    domain: [
      ['x_studio_urgencia', '=', 'si'],
      ['state', 'in', ['purchase', 'done']],
      ['company_id', '=', companyId],
    ],
    fields: ['name', 'date_order', 'amount_total', 'currency_rate', 'partner_id', 'x_studio_motivo', 'invoice_ids'],
  });
  const facturaIds = [...new Set(ordenes.flatMap((o) => o.invoice_ids))];
  const lineas = facturaIds.length
    ? await searchReadAll<{ move_id: M2O; matched_debit_ids: number[] }>({
        model: 'account.move.line',
        domain: [
          ['move_id', 'in', facturaIds],
          ['account_type', '=', 'liability_payable'],
          ['parent_state', '=', 'posted'],
        ],
        fields: ['move_id', 'matched_debit_ids'],
      })
    : [];
  const parcialIds = [...new Set(lineas.flatMap((l) => l.matched_debit_ids))];
  const parciales = parcialIds.length
    ? await searchReadAll<{ id: number; amount: number; max_date: string }>({ model: 'account.partial.reconcile', domain: [['id', 'in', parcialIds]], fields: ['amount', 'max_date'] })
    : [];
  const parcialPorId = new Map(parciales.map((p) => [p.id, p]));
  const pagosDeFactura = new Map<number, { fecha: string; monto: number }[]>();
  for (const l of lineas) {
    if (!l.move_id) continue;
    const lista = pagosDeFactura.get(l.move_id[0]) ?? [];
    for (const id of l.matched_debit_ids) {
      const p = parcialPorId.get(id);
      if (p) lista.push({ fecha: p.max_date, monto: p.amount });
    }
    pagosDeFactura.set(l.move_id[0], lista);
  }
  // Una factura puede venir de más de una orden: se cuenta una sola vez (en la primera orden que la trae).
  const usadas = new Set<number>();
  return ordenes
    .map((o): CompraUrgentePagada => {
      const pagos: { fecha: string; monto: number }[] = [];
      for (const f of o.invoice_ids) {
        if (usadas.has(f)) continue;
        usadas.add(f);
        pagos.push(...(pagosDeFactura.get(f) ?? []));
      }
      pagos.sort((a, b) => a.fecha.localeCompare(b.fecha));
      return {
        orden: o.name,
        proveedor: o.partner_id ? o.partner_id[1] : '—',
        fecha: o.date_order ? o.date_order.slice(0, 10) : '',
        motivo: o.x_studio_motivo || '',
        comprado: o.currency_rate > 0 ? o.amount_total / o.currency_rate : o.amount_total,
        pagado: pagos.reduce((a, p) => a + p.monto, 0),
        pagos,
      };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/** Tipo de cuenta de cada cuenta de la empresa. */
async function cuentasDeLaEmpresa(companyId: number) {
  const rows = await searchReadAll<{ id: number; code: string; name: string; account_type: string }>({
    model: 'account.account',
    domain: [['company_id', '=', companyId]],
    fields: ['code', 'name', 'account_type'],
  });
  return new Map(rows.map((r) => [r.id, r]));
}

/** 2.3 — saldo acumulado por tipo de cuenta al cierre de cada mes del año. */
async function saldosCorrientes(year: number, companyId: number, cuentas: Map<number, { account_type: string }>) {
  const tipos = [...TIPOS_ACTIVO_CORRIENTE, ...TIPOS_PASIVO_CORRIENTE] as string[];
  const ids = [...cuentas.entries()].filter(([, c]) => tipos.includes(c.account_type)).map(([id]) => id);
  const base: OdooDomain = [
    ['company_id', '=', companyId],
    ['parent_state', '=', 'posted'],
    ['account_id', 'in', ids],
  ];
  const [antes, delAnio] = await Promise.all([
    readGroup({ model: 'account.move.line', domain: [...base, ['date', '<', `${year}-01-01`]], fields: ['balance:sum'], groupBy: ['account_id'] }),
    readGroup({ model: 'account.move.line', domain: [...base, ['date', '>=', `${year}-01-01`], ['date', '<', `${year + 1}-01-01`]], fields: ['balance:sum'], groupBy: ['account_id', 'date:month'] }),
  ]);
  const tipoDe = (r: OdooReadGroupResult) => {
    const acc = r.account_id as M2O;
    return acc ? cuentas.get(acc[0])?.account_type : undefined;
  };
  const inicial = new Map<string, number>();
  for (const r of antes) {
    const t = tipoDe(r);
    if (t) inicial.set(t, (inicial.get(t) ?? 0) + Number(r.balance ?? 0));
  }
  const movMes = new Map<string, Map<string, number>>();
  for (const r of delAnio) {
    const t = tipoDe(r);
    const mes = mesDeGrupo(r, 'date:month');
    if (!t || !mes) continue;
    const m = movMes.get(mes) ?? new Map<string, number>();
    m.set(t, (m.get(t) ?? 0) + Number(r.balance ?? 0));
    movMes.set(mes, m);
  }
  const acumulado = new Map(inicial);
  const porMes = new Map<string, Map<string, number>>();
  for (let i = 0; i < 12; i++) {
    const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
    for (const [t, v] of movMes.get(mes) ?? []) acumulado.set(t, (acumulado.get(t) ?? 0) + v);
    porMes.set(mes, new Map(acumulado));
  }
  return porMes;
}

const diaSiguiente = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 2.4 — saldo al cierre de cada día de las cuentas del fondo ocioso, promediado por mes (hasta hoy). */
async function fondoOcioso(year: number, hoy: string, companyId: number, cuentas: Map<number, { code: string }>) {
  const codigos = new Set(CUENTAS_FONDO_OCIOSO.map((c) => c.codigo));
  const ids = [...cuentas.entries()].filter(([, c]) => codigos.has(c.code)).map(([id]) => id);
  const codigoDe = (r: OdooReadGroupResult) => {
    const acc = r.account_id as M2O;
    return acc ? cuentas.get(acc[0])?.code : undefined;
  };
  const base: OdooDomain = [
    ['company_id', '=', companyId],
    ['parent_state', '=', 'posted'],
    ['account_id', 'in', ids],
  ];
  const [antes, diarios] = await Promise.all([
    readGroup({ model: 'account.move.line', domain: [...base, ['date', '<', `${year}-01-01`]], fields: ['balance:sum'], groupBy: ['account_id'] }),
    readGroup({ model: 'account.move.line', domain: [...base, ['date', '>=', `${year}-01-01`], ['date', '<', `${year + 1}-01-01`]], fields: ['balance:sum'], groupBy: ['account_id', 'date:day'] }),
  ]);
  const saldo = new Map<string, number>();
  for (const r of antes) {
    const c = codigoDe(r);
    if (c) saldo.set(c, (saldo.get(c) ?? 0) + Number(r.balance ?? 0));
  }
  const movDia = new Map<string, Map<string, number>>(); // día → código → movimiento
  for (const r of diarios) {
    const c = codigoDe(r);
    const dia = r.__range?.['date:day']?.from;
    if (!c || !dia) continue;
    const m = movDia.get(dia) ?? new Map<string, number>();
    m.set(c, (m.get(c) ?? 0) + Number(r.balance ?? 0));
    movDia.set(dia, m);
  }
  const porMes = new Map<string, { dias: number; suma: number; porCuenta: Map<string, number> }>();
  const fin = hoy < `${year + 1}-01-01` ? hoy : `${year}-12-31`;
  for (let dia = `${year}-01-01`; dia <= fin; dia = diaSiguiente(dia)) {
    for (const [c, v] of movDia.get(dia) ?? []) saldo.set(c, (saldo.get(c) ?? 0) + v);
    const mes = dia.slice(0, 7);
    const m = porMes.get(mes) ?? { dias: 0, suma: 0, porCuenta: new Map<string, number>() };
    m.dias += 1;
    for (const [c, v] of saldo) {
      m.suma += v;
      m.porCuenta.set(c, (m.porCuenta.get(c) ?? 0) + v);
    }
    porMes.set(mes, m);
  }
  return porMes;
}

/** 2.5 — meses medidos del tablero de Compras MP (la versión publicada en Supabase o, si no hay, la foto del libro). */
async function presupuestoMp(): Promise<{ meses: MesPresupuestoMp[]; origen: 'publicado' | 'foto' }> {
  const guardado = await leerEstadoPresupuestoMp();
  type Estado = { retro?: unknown[][]; cerrados?: { clave: number; version?: string; rows: unknown[][] }[] };
  const estado = (guardado ? guardado.datos : snapshotMp) as Estado;
  const meses: MesPresupuestoMp[] = [];
  const porCategoria = (filas: { cat: string; mv: number; rv: number }[]) => {
    const g = new Map<string, { categoria: string; presupuestado: number; real: number }>();
    for (const f of filas) {
      const c = g.get(f.cat) ?? { categoria: f.cat, presupuestado: 0, real: 0 };
      c.presupuestado += f.mv;
      c.real += f.rv;
      g.set(f.cat, c);
    }
    return [...g.values()].sort((a, b) => b.real + b.presupuestado - (a.real + a.presupuestado));
  };
  // Retro: [mes, sku, categoría, abc, origen, costo, consumo u, presupuesto u, real u, facturado]; año del libro: 2026.
  const retro = (estado.retro ?? []).map((r) => ({ m: Number(r[0]), cat: String(r[2] ?? 'Sin categoría'), mv: Number(r[7] ?? 0) * Number(r[5] ?? 0), rv: Number(r[8] ?? 0) * Number(r[5] ?? 0) }));
  for (const m of [...new Set(retro.map((r) => r.m))].sort((a, b) => a - b)) {
    const filas = retro.filter((r) => r.m === m);
    meses.push({
      mes: `2026-${String(m).padStart(2, '0')}`,
      tipo: 'retro',
      version: null,
      presupuestado: filas.reduce((a, r) => a + r.mv, 0),
      real: filas.reduce((a, r) => a + r.rv, 0),
      categorias: porCategoria(filas),
    });
  }
  // Cerrados: filas [sku, categoría, abc, origen, costo, consumo u, presupuesto u, real u, presupuesto $, real $].
  for (const c of [...(estado.cerrados ?? [])].sort((a, b) => a.clave - b.clave)) {
    const filas = c.rows.map((r) => ({ cat: String(r[1] ?? 'Sin categoría'), mv: Number(r[8] ?? 0), rv: Number(r[9] ?? 0) }));
    const clave = String(c.clave);
    meses.push({
      mes: `${clave.slice(0, 4)}-${clave.slice(4, 6)}`,
      tipo: 'cerrado',
      version: c.version ?? null,
      presupuestado: filas.reduce((a, r) => a + r.mv, 0),
      real: filas.reduce((a, r) => a + r.rv, 0),
      categorias: porCategoria(filas),
    });
  }
  return { meses, origen: guardado ? 'publicado' : 'foto' };
}

export async function getLiquidezFinanzas(year: number): Promise<LiquidezFinanzas> {
  return withTtlCache(`finanzas-liquidez:${year}`, 10 * 60 * 1000, () => calcular(year));
}

async function calcular(year: number): Promise<LiquidezFinanzas> {
  const hoy = getArgentinaTodayIso();
  const mesHoy = hoy.slice(0, 7);
  const desde = `${year}-01-01`;
  const hasta = `${year + 1}-01-01`;
  const { companyId } = await getFronteraCompany();
  const cuentas = await cuentasDeLaEmpresa(companyId);

  const [flujo, urgentes, corrientes, fondo, mp, numeros] = await Promise.all([
    previstoVsReal(desde, hasta, companyId),
    comprasUrgentes(companyId),
    saldosCorrientes(year, companyId, cuentas),
    fondoOcioso(year, hoy, companyId, cuentas),
    presupuestoMp(),
    getNumerosFinanzas(year),
  ]);

  const pagadoUrgentePorMes = new Map<string, number>();
  const compradoUrgentePorMes = new Map<string, number>();
  for (const o of urgentes) {
    if (o.fecha) compradoUrgentePorMes.set(o.fecha.slice(0, 7), (compradoUrgentePorMes.get(o.fecha.slice(0, 7)) ?? 0) + o.comprado);
    for (const p of o.pagos) pagadoUrgentePorMes.set(p.fecha.slice(0, 7), (pagadoUrgentePorMes.get(p.fecha.slice(0, 7)) ?? 0) + p.monto);
  }
  const nombreFondo = new Map(CUENTAS_FONDO_OCIOSO.map((c) => [c.codigo, c.nombre]));

  const meses: MesLiquidez[] = Array.from({ length: 12 }, (_, i) => {
    const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
    const futuro = mes > mesHoy;
    const cobrosPrevistos = flujo.cobrosPrev.get(mes) ?? 0;
    const cobrosReales = flujo.cobrosReal.get(mes) ?? 0;
    // Facturas de proveedor y pagos salen con signo negativo: se pasan a positivo.
    const pagosPrevistos = -(flujo.pagosPrev.get(mes) ?? 0);
    const pagosReales = -(flujo.pagosReal.get(mes) ?? 0);
    const previsto = cobrosPrevistos + pagosPrevistos;
    const desvio = Math.abs(cobrosReales - cobrosPrevistos) + Math.abs(pagosReales - pagosPrevistos);
    const precision = !futuro && previsto > 0 ? Math.max(0, 100 - (desvio / previsto) * 100) : null;

    const saldos = corrientes.get(mes) ?? new Map<string, number>();
    const activo = TIPOS_ACTIVO_CORRIENTE.reduce((a, t) => a + (saldos.get(t) ?? 0), 0);
    const pasivo = -TIPOS_PASIVO_CORRIENTE.reduce((a, t) => a + (saldos.get(t) ?? 0), 0);
    const porTipo = [...TIPOS_ACTIVO_CORRIENTE, ...TIPOS_PASIVO_CORRIENTE].map((t) => ({
      tipo: t,
      nombre: NOMBRE_TIPO[t] ?? t,
      saldo: (TIPOS_PASIVO_CORRIENTE as readonly string[]).includes(t) ? -(saldos.get(t) ?? 0) : saldos.get(t) ?? 0,
    }));

    const f = fondo.get(mes);
    const nm = numeros.meses[i]!;
    return {
      mes,
      futuro,
      enCurso: mes === mesHoy,
      cobrosPrevistos,
      cobrosReales,
      pagosPrevistos,
      pagosReales,
      precision,
      pagadoUrgente: pagadoUrgentePorMes.get(mes) ?? 0,
      compradoUrgente: compradoUrgentePorMes.get(mes) ?? 0,
      activoCorriente: futuro ? 0 : activo,
      pasivoCorriente: futuro ? 0 : pasivo,
      coeficiente: !futuro && pasivo > 0 ? activo / pasivo : null,
      porTipo: futuro ? [] : porTipo,
      fondoOcioso: f && f.dias > 0 ? f.suma / f.dias : null,
      diasFondo: f?.dias ?? 0,
      fondoPorCuenta: f
        ? [...f.porCuenta.entries()]
            .map(([codigo, suma]) => ({ codigo, nombre: nombreFondo.get(codigo) ?? codigo, promedio: suma / f.dias }))
            .sort((a, b) => b.promedio - a.promedio)
        : [],
      plazoAcordado: nm.dso.plazo,
      dsoEfectivo: nm.dso.efectivo,
      cobradoDso: nm.dso.cobrado,
      diasPlazo: nm.dso.diasPlazo,
      montoPlazo: nm.dso.montoPlazo,
      diasEfectivo: nm.dso.diasEfectivo,
    };
  });

  return {
    year,
    hoy,
    meses,
    urgentes,
    presupuestoMp: mp.meses,
    presupuestoMpOrigen: mp.origen,
    clientesDso: numeros.clientes,
    cuentasFondo: CUENTAS_FONDO_OCIOSO,
  };
}
