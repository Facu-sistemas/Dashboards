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

/**
 * Empresa que emite el documento. En Odoo hay dos compañías con cartera: Frontera Living S.A (id 1, factura real, a plazo) y
 * Presupuesto (id 2, "presupuesto", se cobra contado). Cambia la metodología de cobro, por eso se pueden ver por separado.
 * (Las compañías JAFRANGALU, 19 y 22, son las equivalentes de otra razón social: 22 es su "presupuesto".)
 */
export type Empresa = 'todas' | 'factura' | 'presupuesto';
export const EMPRESAS_FILTRO: { clave: Empresa; etiqueta: string }[] = [
  { clave: 'todas', etiqueta: 'Todas' },
  { clave: 'factura', etiqueta: 'Frontera Living (facturas)' },
  { clave: 'presupuesto', etiqueta: 'Presupuesto' },
];
const COMPANIAS_PRESUPUESTO = [2, 22];
export type TipoDocumento = 'Factura' | 'Presupuesto';
export const tipoDeCompania = (companyId: number): TipoDocumento => (COMPANIAS_PRESUPUESTO.includes(companyId) ? 'Presupuesto' : 'Factura');
export const esEmpresa = (v: unknown): v is Empresa => v === 'todas' || v === 'factura' || v === 'presupuesto';
const coincide = (empresa: Empresa, companyId: number) => empresa === 'todas' || (empresa === 'presupuesto') === COMPANIAS_PRESUPUESTO.includes(companyId);

/** Partners que el filtro de Andy deja afuera, más las empresas del grupo (Frontera Living S.A y Presupuesto). */
export const EMPRESAS_GRUPO = [1, 7];

/** Contactos que Andy deja afuera de su medición de cobranzas (IDs del filtro "P/ tablero medición" de Odoo, id 490). */
const IDS_EXCLUIDOS = [29486, 28444, 29597, 29631, 31880, 36072, 29985, 37415, 31322, 7];
/** Además del filtro de Odoo: FIDEICOMISO EL CHAÑAR III (pedido de Facu, 31/12/2026). */
const IDS_EXCLUIDOS_EXTRA = [273273];
/** Los mismos por nombre exacto (con Ñ, como están en Odoo), para agarrar también sus contactos duplicados o archivados. */
const NOMBRES_EXCLUIDOS = ['BONO ALBERTO', 'BONO GASTON', 'BONO FRANCO', 'BONO LUCAS', 'BONO JACQUELINE', 'BOVO OLGA', 'FIDEICOMISO INMOBILIARIO COMPLEJO DOS CHAÑAR', 'FIDEICOMISO INMOBILIARIO COMPLEJO UNO CHAÑAR', 'Presupuesto'];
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
    return [...new Set([...EMPRESAS_GRUPO, ...IDS_EXCLUIDOS, ...IDS_EXCLUIDOS_EXTRA, ...ps.map((p) => p.id)])];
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

/** Una factura o presupuesto vencido de un cliente (para abrir el detalle en la tabla). */
export interface DocumentoVencido {
  id: number;
  numero: string;
  tipo: TipoDocumento;
  /** Mes de la factura (YYYY-MM). */
  mes: string | null;
  vence: string;
  atraso: number;
  saldo: number;
}

export interface ClienteVencido {
  partnerId: number;
  documentos: DocumentoVencido[];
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

/** Crédito otorgado de una empresa (sin el límite: el límite es por cliente, no por empresa). */
export interface ExposicionEmpresa {
  porCobrar: number;
  cheques: number;
  pedidos: number;
  total: number;
  clientes: number;
}

export interface RiesgoCredito {
  /** Día en que se calculó (hoy, hora Argentina). */
  asOf: string;
  /** Empresa por la que se filtró (cartera, antigüedad y exposición). */
  empresa: Empresa;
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
    /** Las dos empresas lado a lado, siempre (no depende del filtro). */
    porEmpresa: { factura: ExposicionEmpresa; presupuesto: ExposicionEmpresa };
    clientes: { partnerId: number; nombre: string; porCobrar: number; cheques: number; pedidos: number; total: number; limite: number }[];
  };
  exceso: {
    clientes: ClienteExceso[];
    cantidad: number;
    monto: number;
    /** false = el filtro es de una sola empresa: el límite de crédito es del cliente (suma de las dos), no se mide por empresa. */
    aplica: boolean;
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

type Factura = {
  id: number;
  name: string;
  partner_id: M2O;
  company_id: M2O;
  invoice_date: string | false;
  invoice_date_due: string | false;
  amount_residual_signed: number;
  amount_total_signed: number;
};

/** Lo que se lee de Odoo (una sola vez, 10 minutos): el filtro por empresa se aplica después, en memoria. */
async function cargarBase() {
  const hoy = getArgentinaTodayIso();
  const excluidos = await partnersExcluidosMedicion();
  const hace12 = `${Number(hoy.slice(0, 4)) - 1}-${hoy.slice(5, 7)}-01`;
  const [abiertas, ultimas, credito] = await Promise.all([
    searchReadAll<Factura>({
      model: 'account.move',
      domain: [
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['payment_state', 'in', ['not_paid', 'partial']],
        ['partner_id', 'not in', excluidos],
      ],
      fields: ['name', 'partner_id', 'company_id', 'invoice_date', 'invoice_date_due', 'amount_residual_signed', 'amount_total_signed'],
    }),
    // Todo lo facturado en los últimos 12 meses (para el % vencido por mes de factura).
    searchReadAll<Pick<Factura, 'invoice_date' | 'amount_total_signed' | 'company_id'>>({
      model: 'account.move',
      domain: [
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['invoice_date', '>=', hace12],
        ['partner_id', 'not in', excluidos],
      ],
      fields: ['invoice_date', 'amount_total_signed', 'company_id'],
    }),
    getCreditoClientes(),
  ]);
  return { hoy, excluidos: new Set(excluidos), abiertas, ultimas, credito };
}

const getBase = () => withTtlCache('finanzas-credito:base', 10 * 60 * 1000, cargarBase);

async function calcular(empresa: Empresa): Promise<RiesgoCredito> {
  const base = await getBase();
  const { hoy, excluidos, credito } = base;
  const abiertas = base.abiertas.filter((f) => coincide(empresa, f.company_id ? f.company_id[0] : 1));
  const ultimas = base.ultimas.filter((f) => coincide(empresa, f.company_id ? f.company_id[0] : 1));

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
      c = { partnerId: id, documentos: [], nombre: f.partner_id ? f.partner_id[1] : 'Sin cliente', carteraAbierta: 0, vencida: 0, d30: 0, d60: 0, d90: 0, d90mas: 0, facturasVencidas: 0, diasMaxVencido: 0, pctVencido: null };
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
    c.documentos.push({ id: f.id, numero: f.name, tipo: tipoDeCompania(f.company_id ? f.company_id[0] : 1), mes, vence: f.invoice_date_due, atraso, saldo: monto });
    if (mes) vencidoMes.set(mes, (vencidoMes.get(mes) ?? 0) + monto);
  }

  const pctDe = (parte: number, total: number) => (total > 0 ? (parte / total) * 100 : null);
  const tramos: TramoVencido[] = TRAMOS.map((t) => ({ clave: t.clave, etiqueta: t.etiqueta, monto: tramoMonto[t.clave], facturas: tramoFact[t.clave], pct: pctDe(tramoMonto[t.clave], abierta) }));

  const clientesVencidos = [...porCliente.values()]
    .filter((c) => c.vencida > 0)
    .map((c) => ({ ...c, documentos: c.documentos.sort((a, b) => b.atraso - a.atraso), pctVencido: pctDe(c.vencida, c.carteraAbierta) }))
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
  // Solo clientes con crédito otorgado hoy, y sin lo que Andy deja afuera de la medición (fideicomisos, empleados, bonos, venta online…):
  // los que tienen límite cargado pero no deben nada no cuentan.
  const clientesCredito = credito.clientes.filter((c) => !excluidos.has(c.partnerId) && c.totalCredito > 0);
  const partes = (c: (typeof clientesCredito)[number]) => ({
    factura: { porCobrar: c.totalPorCobrar - c.totalPorCobrarPresupuesto, cheques: c.totalChequesActivos - c.totalChequesActivosPresupuesto, pedidos: c.pedidosPendientes - c.pedidosPendientesPresupuesto },
    presupuesto: { porCobrar: c.totalPorCobrarPresupuesto, cheques: c.totalChequesActivosPresupuesto, pedidos: c.pedidosPendientesPresupuesto },
  });
  const sumaEmpresa = (clave: 'factura' | 'presupuesto'): ExposicionEmpresa => {
    const r: ExposicionEmpresa = { porCobrar: 0, cheques: 0, pedidos: 0, total: 0, clientes: 0 };
    for (const c of clientesCredito) {
      const p = partes(c)[clave];
      const t = p.porCobrar + p.cheques + p.pedidos;
      if (t <= 0) continue;
      r.porCobrar += p.porCobrar;
      r.cheques += p.cheques;
      r.pedidos += p.pedidos;
      r.total += t;
      r.clientes += 1;
    }
    return r;
  };
  const filas = clientesCredito
    .map((c) => {
      const p = partes(c);
      const sel = empresa === 'todas' ? { porCobrar: c.totalPorCobrar, cheques: c.totalChequesActivos, pedidos: c.pedidosPendientes } : p[empresa];
      return { partnerId: c.partnerId, nombre: c.partnerName, porCobrar: sel.porCobrar, cheques: sel.cheques, pedidos: sel.pedidos, total: sel.porCobrar + sel.cheques + sel.pedidos, limite: empresa === 'todas' ? c.limiteCredito : 0 };
    })
    .filter((c) => c.total > 0);
  const expo = filas.reduce(
    (a, c) => ({ total: a.total + c.total, porCobrar: a.porCobrar + c.porCobrar, cheques: a.cheques + c.cheques, pedidos: a.pedidos + c.pedidos, limite: a.limite + c.limite }),
    { total: 0, porCobrar: 0, cheques: 0, pedidos: 0, limite: 0 }
  );
  const aplicaLimite = empresa === 'todas';
  const exceso: ClienteExceso[] = aplicaLimite
    ? filas
        .filter((c) => c.limite > 0 && c.total > c.limite)
        .map((c) => ({ partnerId: c.partnerId, nombre: c.nombre, totalCredito: c.total, limite: c.limite, exceso: c.total - c.limite, excesoPct: c.limite >= LIMITE_SIMBOLICO ? ((c.total - c.limite) / c.limite) * 100 : null }))
        .sort((a, b) => b.exceso - a.exceso)
    : [];

  return {
    asOf: hoy,
    empresa,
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
      porEmpresa: { factura: sumaEmpresa('factura'), presupuesto: sumaEmpresa('presupuesto') },
      clientes: filas,
    },
    exceso: {
      clientes: exceso,
      cantidad: exceso.length,
      monto: exceso.reduce((s, c) => s + c.exceso, 0),
      aplica: aplicaLimite,
      sinLimite: aplicaLimite ? filas.filter((c) => c.limite <= 0).length : 0,
      conLimite: aplicaLimite ? filas.filter((c) => c.limite > 0).length : 0,
    },
  };
}

export function getRiesgoCredito(empresa: Empresa = 'todas'): Promise<RiesgoCredito> {
  return withTtlCache(`finanzas-credito:datos:${empresa}`, 10 * 60 * 1000, () => calcular(empresa));
}
