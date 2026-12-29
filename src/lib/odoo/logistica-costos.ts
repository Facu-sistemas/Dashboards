import { readGroup, searchReadAll, searchReadPorLotes } from './client';
import { conCachePersistente } from '@/lib/cache-persistente';
import { monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { numeroAR } from './rentabilidad/planilla-google';
import { fechaIso, GID_PLANILLA, leerPestanaPlanilla } from './logistica-planilla';
import { getFacturacionGerencia, getFacturacionTotalPesosRango } from './facturacion-gerencia';
import type { ApunteLogistica } from '@/components/logistica/ArbolGastos';

/**
 * Costos logísticos (Logística > Costos logísticos, y LOG-02 / LOG-03 del Tablero central). Todo solo lectura.
 *
 * 1) Gastos del área = apuntes analíticos del plan LOGÍSTICA (Contabilidad > Reportes analíticos), por empresa y por cuenta
 *    (Transporte de terceros / Transporte propio / Depósito). Los gastos son importes negativos en Odoo: acá van en positivo.
 * 2) "Despacho valorizado" = la Facturación y el Recupero de flete de la pantalla vieja del Power BI de logística: lo despachado
 *    a clientes en el mes (movimientos hechos hacia Partners/Customers, menos las devoluciones desde Partners/Customers, por
 *    fecha de traslado) × el precio unitario con descuento y recargo de la línea de venta (Facturación) o × el recargo (Recupero
 *    de flete). Es valor remitido, NO es lo facturado: sirve para comparar con esa pantalla.
 * 3) Índice de costo por m³ (ideal / real) = el del Power BI de logística:
 *      (costo ideal + ajustes de las cargas) ÷ (costo real + fletes a clientes), por la fecha de la carga.
 *    Costo real de cada camión = km × tarifa por km de su proveedor vigente a la fecha de la carga (planilla, pestañas CARGAS,
 *    CAMIONES y PROVEEDOR). Costo ideal = Σ de cada línea despachada de la carga: m³ ÷ 95 × km tope de la banda de flete de la
 *    región del cliente × 2 (ida y vuelta) × tarifa por km de BENETTI a la fecha de traslado. Las bandas son las del Power BI.
 *    El índice de un mes (octubre 90,06 %, noviembre 97,74 %) coincide con el del Power BI (90,03 % y 97,83 %).
 */

const CUSTOMERS = 'Partners/Customers';
const ARG_UTC_OFFSET_H = 3;
const CAPACIDAD_CAMION_M3 = 95;
const CHUNK = 400;
const TTL_ABIERTO_MS = 2 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

/** Km tope de cada banda de flete (% del flete cobrado según la región del cliente) — tabla "Porcentajes de Cobro" del Power BI. */
export const KM_TOPE_BANDA: Record<string, number> = { '0': 0, '5': 400, '8.75': 650, '12.5': 1100, '16.2': 1450, '20': 1700, '25': 2200 };

const mesActual = () => getArgentinaTodayIso().slice(0, 7);
const ttl = (mes: string) => (mes < mesActual() ? TTL_CERRADO_MS : TTL_ABIERTO_MS);
const sumar = (a: Record<string, number>, k: string, v: number) => {
  a[k] = (a[k] ?? 0) + v;
};
const utcInicioDia = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;
const fechaArgentina = (utc: string) => new Date(new Date(`${utc.replace(' ', 'T')}Z`).getTime() - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);

/* ───────────────────────────── 1) Gastos del área ───────────────────────────── */

export interface GastosLogisticaMes {
  mes: string;
  total: number;
  /** Por cuenta del plan Logística (sumando las dos empresas). */
  porCuenta: Record<string, number>;
  /** Por empresa y, adentro, por cuenta. */
  porEmpresa: Record<string, Record<string, number>>;
}

/**
 * Mes en curso: las facturas de los camioneros se cargan en Odoo recién cerca del día 10 del mes siguiente, así que ese mes se completa con
 * el costo real de las cargas de la planilla REGISTRO DE CARGAS (km × tarifa por km de cada camión). Cuando el mes cierra, Odoo ya tiene
 * esas facturas y la planilla deja de sumarse (si no, se contaría dos veces).
 */
const sumaPlanilla = (mes: string) => mes === mesActual();

async function apuntesDePlanilla(mes: string, filtro?: (c: CargaCosto) => boolean): Promise<ApunteLogistica[]> {
  if (!sumaPlanilla(mes)) return [];
  const d = await getCostoM3Mes(mes);
  const cargas = d.porCarga.filter((c) => (filtro ? filtro(c) : true));
  const total = cargas.reduce((a, c) => a + c.costoReal, 0);
  if (!(total > 0)) return [];
  const km = cargas.reduce((a, c) => a + c.km, 0);
  return [
    {
      id: -1,
      fecha: getArgentinaTodayIso(),
      empresa: 'Planilla de cargas (mes en curso)',
      categoria: 'TRANSPORTE DE TERCEROS',
      cuenta: 'Costo real de las cargas',
      contacto: 'Camioneros de la planilla',
      descripcion: `REGISTRO DE CARGAS: ${cargas.length} camiones, ${n0(km)} km × tarifa por km de cada proveedor. Se suma solo en el mes en curso`,
      importe: total,
    },
  ];
}
const n0 = (v: number) => v.toLocaleString('es-AR', { maximumFractionDigits: 0 });

export function getGastosLogisticaMes(mes: string): Promise<GastosLogisticaMes> {
  return conCachePersistente('gastos2', mes, ttl(mes), async () => {
    const { start, endExclusive } = monthBounds(mes);
    const grupos = await readGroup({
      model: 'account.analytic.line',
      domain: [['x_plan12_id', '!=', false], ['date', '>=', start], ['date', '<', endExclusive]],
      fields: ['amount'],
      groupBy: ['company_id', 'x_plan12_id'],
      lazy: false,
    });
    const out: GastosLogisticaMes = { mes, total: 0, porCuenta: {}, porEmpresa: {} };
    for (const g of grupos) {
      const nombre = (v: unknown, def: string) => (Array.isArray(v) ? String((v as [number, string])[1]) : def);
      const cuenta = nombre(g.x_plan12_id, 'Sin cuenta');
      const empresa = nombre(g.company_id, 'Sin empresa');
      const importe = -(Number(g.amount) || 0);
      out.total += importe;
      sumar(out.porCuenta, cuenta, importe);
      out.porEmpresa[empresa] ??= {};
      sumar(out.porEmpresa[empresa]!, cuenta, importe);
    }
    for (const a of await apuntesDePlanilla(mes)) {
      out.total += a.importe;
      sumar(out.porCuenta, a.categoria, a.importe);
      out.porEmpresa[a.empresa] ??= {};
      sumar(out.porEmpresa[a.empresa]!, a.categoria, a.importe);
    }
    return out;
  });
}

/** Los apuntes del plan Logística del mes, uno por uno, para el despliegue de la pestaña. */
export async function getApuntesLogisticaMes(mes: string): Promise<ApunteLogistica[]> {
  return [...(await apuntesOdoo(mes)), ...(await apuntesDePlanilla(mes))];
}

function apuntesOdoo(mes: string): Promise<ApunteLogistica[]> {
  return conCachePersistente('apuntes2', mes, ttl(mes), async () => {
    const { start, endExclusive } = monthBounds(mes);
    const filas = await searchReadAll<Record<string, unknown> & { id: number }>({
      model: 'account.analytic.line',
      domain: [['x_plan12_id', '!=', false], ['date', '>=', start], ['date', '<', endExclusive]],
      fields: ['date', 'company_id', 'x_plan12_id', 'general_account_id', 'partner_id', 'name', 'amount', 'move_line_id'],
    });
    const nombre = (v: unknown, def: string) => (Array.isArray(v) ? String((v as [number, string])[1]) : def);
    return filas.map((f) => ({
      id: f.id,
      fecha: String(f.date),
      empresa: nombre(f.company_id, 'Sin empresa'),
      categoria: nombre(f.x_plan12_id, 'Sin cuenta'),
      cuenta: nombre(f.general_account_id, 'Sin cuenta financiera'),
      contacto: nombre(f.partner_id, 'Sin contacto'),
      // El nombre del apunte contable trae el comprobante; los cargados a mano no tienen apunte y quedan con la descripción sola.
      descripcion: nombre(f.move_line_id, String(f.name || 'Sin descripción')),
      importe: -(Number(f.amount) || 0),
    }));
  });
}

/** Costo logístico del mes ÷ facturación total (la de Gerencia) × 100: LOG-02. `null` si el mes no tiene facturación o gastos. */
export async function getCostoLogisticoPct(mes: string): Promise<{ pct: number | null; gastos: GastosLogisticaMes; facturacion: number }> {
  const [gastos, fact] = await Promise.all([getGastosLogisticaMes(mes), getFacturacionGerencia(Number(mes.slice(0, 4)))]);
  const facturacion = fact.real.totalPesos[Number(mes.slice(5, 7)) - 1] ?? 0;
  return { pct: facturacion > 0 && Object.keys(gastos.porCuenta).length > 0 ? (gastos.total / facturacion) * 100 : null, gastos, facturacion };
}

/* ───────────────────────── 2) Despacho valorizado (pantalla vieja) ───────────────────────── */

export interface DespachoValorizadoMes {
  mes: string;
  /** Σ cantidad × precio unitario c/ desc. + recargo de lo despachado a clientes, menos devoluciones. */
  facturacion: number;
  /** Σ cantidad × recargo (el flete cobrado al cliente) de lo despachado, menos devoluciones. */
  recupero: number;
  /** Recupero ÷ (facturación − recupero) × 100, como el "Porcentaje de Recupero" del Power BI. */
  pctRecupero: number | null;
  movimientos: number;
}

interface MoveValorizado extends Record<string, unknown> {
  quantity: number;
  sale_line_id: [number, string] | false;
  location_dest_id: [number, string];
}
interface LineaVenta extends Record<string, unknown> {
  id: number;
  surcharge_price: number;
  surcharge_price_unit: number;
}

export function getDespachoValorizadoMes(mes: string): Promise<DespachoValorizadoMes> {
  return conCachePersistente('despacho1', mes, ttl(mes), async () => {
    const { start, endExclusive } = monthBounds(mes);
    return { mes, ...(await despachoValorizado(start, endExclusive)) };
  });
}

async function despachoValorizado(start: string, endExclusive: string): Promise<Omit<DespachoValorizadoMes, 'mes'>> {
    const moves = await searchReadAll<MoveValorizado>({
      model: 'stock.move',
      domain: [
        ['state', '=', 'done'],
        ['picking_id.date_done', '>=', utcInicioDia(start)],
        ['picking_id.date_done', '<', utcInicioDia(endExclusive)],
        '|',
        ['location_dest_id.complete_name', '=', CUSTOMERS],
        ['location_id.complete_name', '=', CUSTOMERS],
      ],
      fields: ['quantity', 'sale_line_id', 'location_dest_id'],
    });
    const ids = [...new Set(moves.map((m) => (m.sale_line_id ? m.sale_line_id[0] : 0)).filter(Boolean))];
    const lineas = new Map<number, LineaVenta>();
    for (const r of await searchReadPorLotes<LineaVenta>({ model: 'sale.order.line', fields: ['surcharge_price', 'surcharge_price_unit'], context: { active_test: false } }, 'id', ids, CHUNK)) lineas.set(r.id, r);
    let facturacion = 0;
    let recupero = 0;
    for (const m of moves) {
      const l = m.sale_line_id ? lineas.get(m.sale_line_id[0]) : undefined;
      if (!l) continue;
      const signo = m.location_dest_id[1] === CUSTOMERS ? 1 : -1;
      facturacion += signo * m.quantity * (l.surcharge_price_unit || 0);
      recupero += signo * m.quantity * (l.surcharge_price || 0);
    }
    return { facturacion, recupero, pctRecupero: facturacion - recupero > 0 ? (recupero / (facturacion - recupero)) * 100 : null, movimientos: moves.length };
}

/* ───────────────────────── 3) Índice de costo por m³ (ideal / real) ───────────────────────── */

/** Lo despachado a un cliente dentro de una carga (de los movimientos del remito). El costo ideal y el km ideal son exactos; el costo real y los km se reparten por m³ (ver `logistica-zonas.ts`). */
export interface ClienteCarga {
  cliente: string;
  m3: number;
  kmIdeal: number;
  costoIdeal: number;
}

export interface CargaCosto {
  id: string;
  fecha: string;
  zona: string;
  patente: string;
  proveedor: string | null;
  km: number;
  /** $ por km del proveedor del camión a la fecha de la carga (0 si no hay tarifa vigente). */
  tarifa: number;
  costoReal: number;
  fleteClientes: number;
  ajuste: number;
  /** Σ km ideal de las líneas despachadas en la carga. */
  kmIdeal: number;
  /** m³ de clientes sin región en Odoo: no tienen km ideal. */
  m3SinRegion: number;
  /** m³ despachados en los remitos de la carga (con o sin región). */
  m3: number;
  /** Desglose por cliente de los remitos de la carga; vacío si no se encontraron remitos en Odoo. */
  clientes: ClienteCarga[];
  costoIdeal: number;
  /** (costo ideal + ajuste) ÷ (costo real + flete a clientes) × 100. */
  indice: number | null;
}

export interface CostoM3Mes {
  mes: string;
  futuro: boolean;
  camiones: number;
  km: number;
  kmIdeal: number;
  costoReal: number;
  fleteClientes: number;
  ajustes: number;
  costoIdeal: number;
  /** (costo ideal + ajustes) ÷ (costo real + fletes a clientes) × 100; null si no hay costo real. */
  indice: number | null;
  porCarga: CargaCosto[];
  /** Patentes sin proveedor en la pestaña CAMIONES o sin tarifa vigente: su costo real queda en 0. */
  sinTarifa: string[];
  /** m³ despachados en líneas de clientes sin región (o sin %) en Odoo: no tienen km ideal. */
  m3SinRegion: number;
}

export interface Tarifa {
  proveedor: string;
  desde: string;
  hasta: string | null;
  costo: number;
}
export const tarifaVigente = (tarifas: Tarifa[], proveedor: string | null, fecha: string): number => {
  if (!proveedor) return 0;
  const m = tarifas.filter((t) => t.proveedor === proveedor && t.desde <= fecha && (!t.hasta || t.hasta >= fecha));
  return m.length ? Math.max(...m.map((t) => t.costo)) : 0;
};

interface PickingRow extends Record<string, unknown> {
  id: number;
  name: string;
  date_done: string | false;
  partner_id: [number, string] | false;
}
interface MoveCosto extends Record<string, unknown> {
  product_id: [number, string];
  quantity: number;
  picking_id: [number, string];
  partner_id: [number, string] | false;
}

export function getCostoM3Mes(mes: string): Promise<CostoM3Mes> {
  return conCachePersistente('costo-m3c', mes, ttl(mes), () => computeCostoM3(mes));
}

async function computeCostoM3(mes: string): Promise<CostoM3Mes> {
  const vacio: CostoM3Mes = { mes, futuro: mes > mesActual(), camiones: 0, km: 0, kmIdeal: 0, costoReal: 0, fleteClientes: 0, ajustes: 0, costoIdeal: 0, indice: null, porCarga: [], sinTarifa: [], m3SinRegion: 0 };
  if (vacio.futuro) return vacio;
  const { start, endExclusive } = monthBounds(mes);

  const [cargasRows, pedidosRows, ajustesRows, camionesRows, proveedorRows, fleteRows] = await Promise.all([
    leerPestanaPlanilla(GID_PLANILLA.cargas),
    leerPestanaPlanilla(GID_PLANILLA.pedidos),
    leerPestanaPlanilla(GID_PLANILLA.ajustes),
    leerPestanaPlanilla(GID_PLANILLA.camiones),
    leerPestanaPlanilla(GID_PLANILLA.proveedor),
    leerPestanaPlanilla(GID_PLANILLA.fleteClientes),
  ]);
  const cargas = cargasRows
    .map((r) => ({ id: r['ID Carga'] ?? '', fecha: fechaIso(r['Fecha']), zona: r['Zona'] ?? '', patente: r['Patente'] ?? '', km: numeroAR(r['Kilómetros']) ?? 0 }))
    .filter((c): c is { id: string; fecha: string; zona: string; patente: string; km: number } => !!c.id && !!c.fecha && c.fecha >= start && c.fecha < endExclusive);
  if (!cargas.length) return vacio;
  const ids = new Set(cargas.map((c) => c.id));

  const proveedorDe = new Map(camionesRows.filter((c) => c['Patente']).map((c) => [c['Patente']!.toUpperCase(), c['Proveedor'] || null]));
  const tarifas: Tarifa[] = proveedorRows
    .map((p) => ({ proveedor: p['Proveedor'] ?? '', desde: fechaIso(p['VigenciaDesde']) ?? '', hasta: fechaIso(p['VigenciaHasta']), costo: numeroAR(p['Costo x KM']) ?? 0 }))
    .filter((t) => t.proveedor && t.desde);
  const fletePorCarga: Record<string, number> = {};
  for (const f of fleteRows) if (f['ID Carga'] && ids.has(f['ID Carga'])) sumar(fletePorCarga, f['ID Carga'], numeroAR(f['Importe']) ?? 0);
  const ajustePorCarga: Record<string, number> = {};
  for (const a of ajustesRows) if (a['ID Carga'] && ids.has(a['ID Carga'])) sumar(ajustePorCarga, a['ID Carga'], numeroAR(a['Valor']) ?? 0);

  // Remito → carga, y los pickings / líneas despachadas de esos remitos en Odoo.
  const cargaDeRemito = new Map<string, string>();
  for (const p of pedidosRows) if (p['ID Carga'] && p['Remito'] && ids.has(p['ID Carga'])) cargaDeRemito.set(p['Remito'], p['ID Carga']);
  const remitos = [...cargaDeRemito.keys()];
  const pickings = await searchReadPorLotes<PickingRow>({ model: 'stock.picking', fields: ['name', 'date_done', 'partner_id'] }, 'name', remitos, CHUNK);
  const pickingPorId = new Map(pickings.map((p) => [p.id, p]));
  const moves = await searchReadPorLotes<MoveCosto>(
    { model: 'stock.move', domain: [['state', '=', 'done'], ['location_dest_id.complete_name', '=', CUSTOMERS]], fields: ['product_id', 'quantity', 'picking_id', 'partner_id'] },
    'picking_id',
    pickings.map((p) => p.id),
    CHUNK
  );
  const productIds = [...new Set(moves.map((m) => m.product_id[0]))];
  const partnerIds = [...new Set(moves.map((m) => (m.partner_id || pickingPorId.get(m.picking_id[0])?.partner_id || [0])[0]).filter(Boolean) as number[])];
  // Volumen de productos y región de clientes no dependen entre sí: se piden a la vez.
  const [prodRows, partnerRows] = await Promise.all([
    searchReadPorLotes<{ id: number; volume: number }>({ model: 'product.product', fields: ['volume'], context: { active_test: false } }, 'id', productIds, CHUNK),
    searchReadPorLotes<{ id: number; region_id: [number, string] | false }>({ model: 'res.partner', fields: ['region_id'], context: { active_test: false } }, 'id', partnerIds, CHUNK),
  ]);
  const volumen = new Map<number, number>(prodRows.map((r) => [r.id, r.volume || 0]));
  const regionDe = new Map<number, string | null>(partnerRows.map((r) => [r.id, r.region_id ? r.region_id[1] : null]));

  const kmIdealPorCarga: Record<string, number> = {};
  const costoIdealPorCarga: Record<string, number> = {};
  let m3SinRegion = 0;
  const sinRegionPorCarga: Record<string, number> = {};
  const m3PorCarga: Record<string, number> = {};
  const clientesPorCarga: Record<string, Map<string, ClienteCarga>> = {};
  for (const m of moves) {
    const pk = pickingPorId.get(m.picking_id[0]);
    const carga = pk ? cargaDeRemito.get(pk.name) : undefined;
    if (!pk || !carga) continue;
    const m3 = m.quantity * (volumen.get(m.product_id[0]) ?? 0);
    sumar(m3PorCarga, carga, m3);
    const cliente = (m.partner_id || pk.partner_id || [0, 'Sin cliente'])[1] || 'Sin cliente';
    const fila = ((clientesPorCarga[carga] ??= new Map()).get(cliente) ?? { cliente, m3: 0, kmIdeal: 0, costoIdeal: 0 });
    fila.m3 += m3;
    clientesPorCarga[carga]!.set(cliente, fila);
    const region = regionDe.get((m.partner_id || pk.partner_id || [0])[0]) ?? null;
    const pct = region ? /-\s*([\d.,]+)\s*%/.exec(region)?.[1]?.replace(',', '.') : undefined;
    const tope = pct === undefined ? undefined : KM_TOPE_BANDA[String(Number(pct))];
    if (tope === undefined) {
      m3SinRegion += m3;
      sumar(sinRegionPorCarga, carga, m3);
      continue;
    }
    const kmIdeal = (m3 / CAPACIDAD_CAMION_M3) * tope * 2;
    const costo = kmIdeal * tarifaVigente(tarifas, 'BENETTI', pk.date_done ? fechaArgentina(pk.date_done) : start);
    sumar(kmIdealPorCarga, carga, kmIdeal);
    sumar(costoIdealPorCarga, carga, costo);
    fila.kmIdeal += kmIdeal;
    fila.costoIdeal += costo;
  }

  const sinTarifa = new Set<string>();
  const porCarga: CargaCosto[] = cargas
    .map((c) => {
      const proveedor = proveedorDe.get(c.patente.toUpperCase()) ?? null;
      const tarifa = tarifaVigente(tarifas, proveedor, c.fecha);
      if (!tarifa) sinTarifa.add(c.patente || '(sin patente)');
      const costoReal = c.km * tarifa;
      const fleteClientes = fletePorCarga[c.id] ?? 0;
      const ajuste = ajustePorCarga[c.id] ?? 0;
      const costoIdeal = costoIdealPorCarga[c.id] ?? 0;
      return { id: c.id, fecha: c.fecha, zona: c.zona, patente: c.patente, proveedor, km: c.km, tarifa, costoReal, fleteClientes, ajuste, kmIdeal: kmIdealPorCarga[c.id] ?? 0, m3SinRegion: sinRegionPorCarga[c.id] ?? 0, m3: m3PorCarga[c.id] ?? 0, clientes: [...(clientesPorCarga[c.id]?.values() ?? [])], costoIdeal, indice: costoReal + fleteClientes > 0 ? ((costoIdeal + ajuste) / (costoReal + fleteClientes)) * 100 : null };
    })
    .sort((a, b) => (a.fecha === b.fecha ? a.id.localeCompare(b.id) : a.fecha.localeCompare(b.fecha)));

  const tot = (f: (c: CargaCosto) => number) => porCarga.reduce((a, c) => a + f(c), 0);
  const costoReal = tot((c) => c.costoReal);
  const fleteClientes = tot((c) => c.fleteClientes);
  const ajustes = tot((c) => c.ajuste);
  const costoIdeal = tot((c) => c.costoIdeal);
  return {
    mes,
    futuro: false,
    camiones: porCarga.length,
    km: tot((c) => c.km),
    kmIdeal: tot((c) => c.kmIdeal),
    costoReal,
    fleteClientes,
    ajustes,
    costoIdeal,
    indice: costoReal + fleteClientes > 0 ? ((costoIdeal + ajustes) / (costoReal + fleteClientes)) * 100 : null,
    porCarga,
    sinTarifa: [...sinTarifa],
    m3SinRegion,
  };
}

/* ───────────────────────── Agregados por período (para la pestaña) ───────────────────────── */

/** Meses 'YYYY-MM' del año entre dos índices (0-11), sin los que todavía no ocurrieron. */
function mesesDe(year: number, desde: number, hasta: number): string[] {
  const out: string[] = [];
  for (let i = desde; i <= hasta; i++) {
    const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (mes <= mesActual()) out.push(mes);
  }
  return out;
}

/** Filtro Desde / Hasta de la pestaña: fechas 'YYYY-MM-DD', las dos incluidas. */
export interface RangoFechas {
  del: string;
  al: string;
}

/** Meses 'YYYY-MM' que toca el rango. */
function mesesDelRango({ del, al }: RangoFechas): string[] {
  const out: string[] = [];
  for (let y = Number(del.slice(0, 4)), m = Number(del.slice(5, 7)); ; m === 12 ? ((m = 1), y++) : m++) {
    const mes = `${y}-${String(m).padStart(2, '0')}`;
    if (mes > al.slice(0, 7) || mes > mesActual()) return out;
    out.push(mes);
  }
}

const diaSiguiente = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Gastos, facturación, apuntes y despacho de un rango de días, con el mismo criterio que los meses enteros. */
async function periodoPorRango(rango: RangoFechas): Promise<CostosLogisticosPeriodo['periodo']> {
  const meses = mesesDelRango(rango);
  const hastaExcl = diaSiguiente(rango.al);
  const [facturacion, despacho] = await Promise.all([
    getFacturacionTotalPesosRango(rango.del, hastaExcl),
    despachoValorizado(rango.del, hastaExcl),
  ]);
  const enRango = (f: string) => f >= rango.del && f <= rango.al;
  // El renglón de la planilla (mes en curso) se rearma con las cargas del rango, no con todo el mes.
  const odoo = (await enLotes(meses, apuntesOdoo)).flat().filter((a) => enRango(a.fecha));
  const planilla = (await Promise.all(meses.map((m) => apuntesDePlanilla(m, (c) => enRango(c.fecha))))).flat();
  const apuntes = [...odoo, ...planilla];
  const porCuenta: Record<string, number> = {};
  const porEmpresa: Record<string, Record<string, number>> = {};
  let gastos = 0;
  for (const a of apuntes) {
    gastos += a.importe;
    sumar(porCuenta, a.categoria, a.importe);
    sumar((porEmpresa[a.empresa] ??= {}), a.categoria, a.importe);
  }
  return { meses, gastos, facturacion, pct: facturacion > 0 && gastos > 0 ? (gastos / facturacion) * 100 : null, porCuenta, porEmpresa, apuntes, despacho };
}

/** Corre `fn` sobre los meses de a 3 a la vez (no castigar a Odoo). */
async function enLotes<T>(meses: string[], fn: (mes: string) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < meses.length; i += 3) out.push(...(await Promise.all(meses.slice(i, i + 3).map(fn))));
  return out;
}

export interface PuntoGastos {
  mes: string;
  gastos: number;
  facturacion: number;
  pct: number | null;
  porCuenta: Record<string, number>;
  /** Recupero de flete del mes (lo despachado a clientes), para el evolutivo de ganancia / pérdida. */
  recupero: number;
}

export interface CostosLogisticosPeriodo {
  year: number;
  desde: number;
  hasta: number;
  /** Los 12 meses del año (hasta el mes en curso), para el evolutivo. */
  serie: PuntoGastos[];
  /** Período elegido (suma de sus meses). */
  periodo: {
    meses: string[];
    gastos: number;
    facturacion: number;
    pct: number | null;
    porCuenta: Record<string, number>;
    porEmpresa: Record<string, Record<string, number>>;
    apuntes: ApunteLogistica[];
    /** Pantalla vieja del Power BI: valor despachado a clientes, recupero de flete y % de recupero. */
    despacho: { facturacion: number; recupero: number; pctRecupero: number | null };
  };
}

export async function getCostosLogisticosPeriodo(year: number, desde: number, hasta: number, rango?: RangoFechas): Promise<CostosLogisticosPeriodo> {
  const todos = mesesDe(year, 0, 11);
  const elegidos = rango ? [] : mesesDe(year, desde, hasta);
  const fact = await getFacturacionGerencia(year);
  const [gastos, despacho, apuntes] = await Promise.all([enLotes(todos, getGastosLogisticaMes), enLotes(todos, getDespachoValorizadoMes), enLotes(elegidos, getApuntesLogisticaMes)]);
  const serie: PuntoGastos[] = todos.map((mes, i) => {
    const facturacion = fact.real.totalPesos[Number(mes.slice(5, 7)) - 1] ?? 0;
    const g = gastos[i]!;
    return { mes, gastos: g.total, facturacion, pct: facturacion > 0 && Object.keys(g.porCuenta).length > 0 ? (g.total / facturacion) * 100 : null, porCuenta: g.porCuenta, recupero: despacho[i]!.recupero };
  });
  const sel = serie.filter((p) => elegidos.includes(p.mes));
  const porCuenta: Record<string, number> = {};
  const porEmpresa: Record<string, Record<string, number>> = {};
  for (const g of gastos.filter((x) => elegidos.includes(x.mes))) {
    for (const [c, v] of Object.entries(g.porCuenta)) sumar(porCuenta, c, v);
    for (const [e, cs] of Object.entries(g.porEmpresa)) for (const [c, v] of Object.entries(cs)) sumar((porEmpresa[e] ??= {}), c, v);
  }
  const totalGastos = sel.reduce((a, p) => a + p.gastos, 0);
  const totalFact = sel.reduce((a, p) => a + p.facturacion, 0);
  const despachoSel = despacho.filter((d) => elegidos.includes(d.mes));
  const dFact = despachoSel.reduce((a, d) => a + d.facturacion, 0);
  const dRec = despachoSel.reduce((a, d) => a + d.recupero, 0);
  if (rango) return { year, desde, hasta, serie, periodo: await periodoPorRango(rango) };
  return {
    year,
    desde,
    hasta,
    serie,
    periodo: {
      meses: elegidos,
      gastos: totalGastos,
      facturacion: totalFact,
      pct: totalFact > 0 && totalGastos > 0 ? (totalGastos / totalFact) * 100 : null,
      porCuenta,
      porEmpresa,
      apuntes: apuntes.flat(),
      despacho: { facturacion: dFact, recupero: dRec, pctRecupero: dFact - dRec > 0 ? (dRec / (dFact - dRec)) * 100 : null },
    },
  };
}

export interface PuntoCostoM3 {
  mes: string;
  indice: number | null;
  costoReal: number;
  costoIdeal: number;
  camiones: number;
}

export interface CostoM3Periodo {
  year: number;
  desde: number;
  hasta: number;
  serie: PuntoCostoM3[];
  periodo: {
    camiones: number;
    km: number;
    kmIdeal: number;
    costoReal: number;
    fleteClientes: number;
    ajustes: number;
    costoIdeal: number;
    indice: number | null;
    sinTarifa: string[];
    m3SinRegion: number;
  };
  porCarga: CargaCosto[];
}

export async function getCostoM3Periodo(year: number, desde: number, hasta: number, rango?: RangoFechas): Promise<CostoM3Periodo> {
  const todos = mesesDe(year, 0, 11);
  const meses = await enLotes(todos, getCostoM3Mes);
  const serie: PuntoCostoM3[] = meses.map((m) => ({ mes: m.mes, indice: m.indice, costoReal: m.costoReal, costoIdeal: m.costoIdeal, camiones: m.camiones }));
  // Con Desde / Hasta se toman los camiones por la fecha de la carga, aunque el rango cruce de año.
  const elegidos = rango
    ? await enLotes(mesesDelRango(rango), getCostoM3Mes)
    : meses.filter((m) => m.mes >= `${year}-${String(desde + 1).padStart(2, '0')}` && m.mes <= `${year}-${String(hasta + 1).padStart(2, '0')}`);
  const porCarga = elegidos.flatMap((m) => m.porCarga).filter((c) => !rango || (c.fecha >= rango.del && c.fecha <= rango.al));
  const tot = (f: (c: CargaCosto) => number) => porCarga.reduce((a, c) => a + f(c), 0);
  const costoReal = tot((c) => c.costoReal);
  const fleteClientes = tot((c) => c.fleteClientes);
  const ajustes = tot((c) => c.ajuste);
  const costoIdeal = tot((c) => c.costoIdeal);
  return {
    year,
    desde,
    hasta,
    serie,
    periodo: {
      camiones: porCarga.length,
      km: tot((c) => c.km),
      kmIdeal: tot((c) => c.kmIdeal),
      costoReal,
      fleteClientes,
      ajustes,
      costoIdeal,
      indice: costoReal + fleteClientes > 0 ? ((costoIdeal + ajustes) / (costoReal + fleteClientes)) * 100 : null,
      sinTarifa: [...new Set(porCarga.filter((c) => !c.tarifa).map((c) => c.patente || '(sin patente)'))],
      m3SinRegion: tot((c) => c.m3SinRegion),
    },
    porCarga,
  };
}
