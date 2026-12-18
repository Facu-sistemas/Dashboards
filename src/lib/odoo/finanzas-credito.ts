import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { getCreditoClientes } from './credito-clientes';
import { getArgentinaTodayIso } from './oee';
import type { OdooDomain } from './types';

/**
 * Finanzas > Riesgo de crédito (objetivo 3). Solo lectura.
 *  3.0 incobrabilidad: cartera vencida ÷ cartera total (facturas de clientes abiertas), y por mes de factura.
 *  3.1 cartera vencida por antigüedad (1–30, 31–60, 61–90, más de 90 días).
 *  3.2 exposición crediticia por cliente (cheques en cartera + por cobrar + pedidos sin entregar, de credito-clientes.ts).
 *  3.4 exceso de límite de crédito.
 * Los criterios de "vencida" siguen el filtro "Vencidas por cliente" que usa Andy en Odoo (id 480): factura de cliente publicada,
 * con pago pendiente o parcial, vencimiento anterior a hoy, sin los partners que ese filtro deja afuera.
 */

type M2O = [number, string] | false;

/** Partners que el filtro de Andy deja afuera, más las empresas del grupo (Frontera Living S.A y Presupuesto). */
export const EMPRESAS_GRUPO = [1, 7];

/** Contactos que Andy deja afuera de su medición de cobranzas (filtro "P/ tablero medición" de Odoo). */
const NOMBRES_EXCLUIDOS = ['BONO ALBERTO', 'BONO GASTON', 'BONO FRANCO', 'BONO LUCAS', 'BONO JACQUELINE', 'BOVO OLGA', 'FIDEICOMISO INMOBILIARIO COMPLEJO DOS CHANAR', 'FIDEICOMISO INMOBILIARIO COMPLEJO UNO CHANAR', 'Presupuesto'];
/** ...y los contactos cuya referencia contiene alguna de estas palabras. */
const REFERENCIAS_EXCLUIDAS = ['EMPLEADO', 'VENTA ONLINE'];

/**
 * Partners fuera de la medición de cartera vencida: las empresas del grupo y lo que excluye Andy en su filtro
 * "P/ tablero medición" (nombres puntuales + referencia EMPLEADO o VENTA ONLINE). Se resuelve a IDs porque los filtros de Odoo
 * por nombre no se pueden mezclar con la lectura por lotes.
 */
export function partnersExcluidosMedicion(): Promise<number[]> {
  return withTtlCache('finanzas-credito:partners-excluidos', 60 * 60 * 1000, async () => {
    const dominio: OdooDomain = ['|', '|', ['name', 'in', NOMBRES_EXCLUIDOS], ['ref', 'ilike', REFERENCIAS_EXCLUIDAS[0]!], ['ref', 'ilike', REFERENCIAS_EXCLUIDAS[1]!]];
    const ps = await searchReadAll<{ id: number }>({ model: 'res.partner', domain: dominio, fields: ['id'], context: { active_test: false } });
    return [...new Set([...EMPRESAS_GRUPO, ...ps.map((p) => p.id)])];
  });
}

/** Clientes cargados con límite de $1 (en la práctica, sin crédito autorizado): el exceso en % no tiene sentido, se muestra "—". */
const LIMITE_SIMBOLICO = 1000;

export const TRAMOS = [
  { clave: 'd30', etiqueta: '1 a 30 días', desde: 1, hasta: 30 },
  { clave: 'd60', etiqueta: '31 a 60 días', desde: 31, hasta: 60 },
  { clave: 'd90', etiqueta: '61 a 90 días', desde: 61, hasta: 90 },
  { clave: 'd90mas', etiqueta: 'Más de 90 días', desde: 91, hasta: Infinity },
] as const;
export type ClaveTramo = (typeof TRAMOS)[number]['clave'];

export interface TramoVencido {
  clave: ClaveTramo;
  etiqueta: string;
  monto: number;
  facturas: number;
  /** % sobre la cartera total abierta. */
  pct: number | null;
}

export interface MesIncobrabilidad {
  mes: string; // YYYY-MM
  /** Facturado a clientes ese mes (facturas publicadas, con IVA). */
  facturado: number;
  /** De lo facturado ese mes, lo que hoy está vencido y sin cobrar. */
  vencidoHoy: number;
  /** De lo facturado ese mes, lo que sigue sin cobrar (vencido o no). */
  abiertoHoy: number;
  pct: number | null;
}

export interface ClienteVencido {
  partnerId: number;
  nombre: string;
  carteraAbierta: number;
  vencida: number;
  d30: number;
  d60: number;
  d90: number;
  d90mas: number;
  facturasVencidas: number;
  diasMaxVencido: number;
  pctVencido: number | null;
}

export interface ClienteExceso {
  partnerId: number;
  nombre: string;
  totalCredito: number;
  limite: number;
  exceso: number;
  /** Exceso sobre el límite, en %. */
  excesoPct: number | null;
}

export interface FotoDatos {
  carteraAbierta: number;
  vencida: number;
  pctVencida: number | null;
  tramos: Record<ClaveTramo, number>;
  /** En las fotos reconstruidas hacia atrás no se conocen los pedidos sin entregar, el límite ni los excedidos: van en null. */
  exposicion: { total: number; porCobrar: number; cheques: number; pedidos: number | null; limite: number | null };
  clientesExcedidos: number | null;
  montoExcedido: number | null;
  /** true = armada hacia atrás con datos de Odoo, no congelada ese día. */
  reconstruida?: boolean;
}

export interface RiesgoCredito {
  /** Día en que se calculó (hoy, hora Argentina). */
  asOf: string;
  cartera: {
    abierta: number;
    vencida: number;
    noVencida: number;
    pctVencida: number | null;
    facturasAbiertas: number;
    facturasVencidas: number;
    clientesConDeuda: number;
    clientesVencidos: number;
  };
  tramos: TramoVencido[];
  meses: MesIncobrabilidad[];
  clientesVencidos: ClienteVencido[];
  exposicion: {
    total: number;
    porCobrar: number;
    cheques: number;
    pedidos: number;
    limite: number;
    clientes: { partnerId: number; nombre: string; porCobrar: number; cheques: number; pedidos: number; total: number; limite: number }[];
  };
  exceso: {
    clientes: ClienteExceso[];
    cantidad: number;
    monto: number;
    /** Clientes con crédito pero sin límite cargado en Odoo (límite 0): no se puede medir exceso. */
    sinLimite: number;
    conLimite: number;
  };
}

const dias = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

/** Lo que se guarda al "congelar": solo lo necesario para dibujar el histórico. */
export function datosParaFoto(r: RiesgoCredito): FotoDatos {
  const tramos = Object.fromEntries(r.tramos.map((t) => [t.clave, t.monto])) as Record<ClaveTramo, number>;
  return {
    carteraAbierta: r.cartera.abierta,
    vencida: r.cartera.vencida,
    pctVencida: r.cartera.pctVencida,
    tramos,
    exposicion: { total: r.exposicion.total, porCobrar: r.exposicion.porCobrar, cheques: r.exposicion.cheques, pedidos: r.exposicion.pedidos, limite: r.exposicion.limite },
    clientesExcedidos: r.exceso.cantidad,
    montoExcedido: r.exceso.monto,
  };
}

async function calcular(): Promise<RiesgoCredito> {
  const hoy = getArgentinaTodayIso();
  const excluidos = await partnersExcluidosMedicion();
  const hace12 = `${Number(hoy.slice(0, 4)) - 1}-${hoy.slice(5, 7)}-01`;
  type Factura = {
    partner_id: M2O;
    invoice_date: string | false;
    invoice_date_due: string | false;
    amount_residual_signed: number;
    amount_total_signed: number;
  };
  const [abiertas, ultimas, credito] = await Promise.all([
    searchReadAll<Factura>({
      model: 'account.move',
      domain: [
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['payment_state', 'in', ['not_paid', 'partial']],
        ['partner_id', 'not in', excluidos],
      ],
      fields: ['partner_id', 'invoice_date', 'invoice_date_due', 'amount_residual_signed', 'amount_total_signed'],
    }),
    // Todo lo facturado en los últimos 12 meses (para el % vencido por mes de factura).
    searchReadAll<Pick<Factura, 'invoice_date' | 'amount_total_signed'>>({
      model: 'account.move',
      domain: [
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['invoice_date', '>=', hace12],
        ['partner_id', 'not in', excluidos],
      ],
      fields: ['invoice_date', 'amount_total_signed'],
    }),
    getCreditoClientes(),
  ]);

  // ── Cartera y antigüedad ──
  const tramoMonto: Record<ClaveTramo, number> = { d30: 0, d60: 0, d90: 0, d90mas: 0 };
  const tramoFact: Record<ClaveTramo, number> = { d30: 0, d60: 0, d90: 0, d90mas: 0 };
  const porCliente = new Map<number, ClienteVencido>();
  const clientesConDeuda = new Set<number>();
  const abiertoMes = new Map<string, number>();
  const vencidoMes = new Map<string, number>();
  let abierta = 0;
  let vencida = 0;
  let facturasVencidas = 0;

  for (const f of abiertas) {
    const monto = f.amount_residual_signed;
    abierta += monto;
    const id = f.partner_id ? f.partner_id[0] : 0;
    clientesConDeuda.add(id);
    let c = porCliente.get(id);
    if (!c) {
      c = { partnerId: id, nombre: f.partner_id ? f.partner_id[1] : 'Sin cliente', carteraAbierta: 0, vencida: 0, d30: 0, d60: 0, d90: 0, d90mas: 0, facturasVencidas: 0, diasMaxVencido: 0, pctVencido: null };
      porCliente.set(id, c);
    }
    c.carteraAbierta += monto;
    const mes = f.invoice_date ? f.invoice_date.slice(0, 7) : null;
    if (mes) abiertoMes.set(mes, (abiertoMes.get(mes) ?? 0) + monto);
    if (!f.invoice_date_due || f.invoice_date_due >= hoy) continue;
    const atraso = dias(f.invoice_date_due, hoy);
    const tramo = TRAMOS.find((t) => atraso >= t.desde && atraso <= t.hasta)!;
    vencida += monto;
    facturasVencidas += 1;
    tramoMonto[tramo.clave] += monto;
    tramoFact[tramo.clave] += 1;
    c.vencida += monto;
    c[tramo.clave] += monto;
    c.facturasVencidas += 1;
    c.diasMaxVencido = Math.max(c.diasMaxVencido, atraso);
    if (mes) vencidoMes.set(mes, (vencidoMes.get(mes) ?? 0) + monto);
  }

  const pctDe = (parte: number, total: number) => (total > 0 ? (parte / total) * 100 : null);
  const tramos: TramoVencido[] = TRAMOS.map((t) => ({ clave: t.clave, etiqueta: t.etiqueta, monto: tramoMonto[t.clave], facturas: tramoFact[t.clave], pct: pctDe(tramoMonto[t.clave], abierta) }));

  const clientesVencidos = [...porCliente.values()]
    .filter((c) => c.vencida > 0)
    .map((c) => ({ ...c, pctVencido: pctDe(c.vencida, c.carteraAbierta) }))
    .sort((a, b) => b.vencida - a.vencida);

  // ── % vencido por mes de factura (últimos 12 meses + el actual) ──
  const facturadoMes = new Map<string, number>();
  for (const f of ultimas) {
    if (!f.invoice_date) continue;
    const m = f.invoice_date.slice(0, 7);
    facturadoMes.set(m, (facturadoMes.get(m) ?? 0) + f.amount_total_signed);
  }
  const meses: MesIncobrabilidad[] = [...facturadoMes.keys()].sort().map((mes) => {
    const facturado = facturadoMes.get(mes) ?? 0;
    const vencidoHoy = vencidoMes.get(mes) ?? 0;
    return { mes, facturado, vencidoHoy, abiertoHoy: abiertoMes.get(mes) ?? 0, pct: pctDe(vencidoHoy, facturado) };
  });

  // ── Exposición y exceso de límite ──
  // Solo clientes con crédito otorgado hoy: los que tienen límite cargado pero no deben nada no cuentan.
  const clientesCredito = credito.clientes.filter((c) => !EMPRESAS_GRUPO.includes(c.partnerId) && c.totalCredito > 0);
  const expo = clientesCredito.reduce(
    (a, c) => ({ total: a.total + c.totalCredito, porCobrar: a.porCobrar + c.totalPorCobrar, cheques: a.cheques + c.totalChequesActivos, pedidos: a.pedidos + c.pedidosPendientes, limite: a.limite + c.limiteCredito }),
    { total: 0, porCobrar: 0, cheques: 0, pedidos: 0, limite: 0 }
  );
  const exceso: ClienteExceso[] = clientesCredito
    .filter((c) => c.limiteCredito > 0 && c.totalCredito > c.limiteCredito)
    .map((c) => ({ partnerId: c.partnerId, nombre: c.partnerName, totalCredito: c.totalCredito, limite: c.limiteCredito, exceso: c.totalCredito - c.limiteCredito, excesoPct: c.limiteCredito >= LIMITE_SIMBOLICO ? ((c.totalCredito - c.limiteCredito) / c.limiteCredito) * 100 : null }))
    .sort((a, b) => b.exceso - a.exceso);

  return {
    asOf: hoy,
    cartera: {
      abierta,
      vencida,
      noVencida: abierta - vencida,
      pctVencida: pctDe(vencida, abierta),
      facturasAbiertas: abiertas.length,
      facturasVencidas,
      clientesConDeuda: clientesConDeuda.size,
      clientesVencidos: clientesVencidos.length,
    },
    tramos,
    meses,
    clientesVencidos,
    exposicion: {
      ...expo,
      clientes: clientesCredito.map((c) => ({ partnerId: c.partnerId, nombre: c.partnerName, porCobrar: c.totalPorCobrar, cheques: c.totalChequesActivos, pedidos: c.pedidosPendientes, total: c.totalCredito, limite: c.limiteCredito })),
    },
    exceso: {
      clientes: exceso,
      cantidad: exceso.length,
      monto: exceso.reduce((s, c) => s + c.exceso, 0),
      sinLimite: clientesCredito.filter((c) => c.limiteCredito <= 0).length,
      conLimite: clientesCredito.filter((c) => c.limiteCredito > 0).length,
    },
  };
}

export function getRiesgoCredito(): Promise<RiesgoCredito> {
  return withTtlCache('finanzas-credito:datos', 10 * 60 * 1000, calcular);
}
