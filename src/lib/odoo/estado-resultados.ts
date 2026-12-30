import { readGroup } from '@/lib/odoo/client';
import { withTtlCache } from '@/lib/cache';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { getFacturacionTest } from '@/lib/odoo/rentabilidad/facturacion-test';
import {
  MASA_SALARIAL,
  PCT_DESPERDICIO,
  UNS,
  UNS4,
  armarLineas,
  ceroUn,
  clasificar,
  codigoCuenta,
  esProductoFlete,
  mesesCerrados,
  porcentajes4,
  repartir,
  sumarSumas,
  sumasVacias,
  unDeCategoria,
  type Destino,
  type LineaEr,
  type PorUn,
  type Reparto,
  type SumasEr,
  type Un,
  type Un4,
} from '@/lib/estado-resultados-calc';
import { leerCierreEr, type InfoCierre } from '@/lib/supabase/er-cierres';

/**
 * Gerencia General > Estado de resultados. SOLO LECTURA de Odoo, en vivo (reglas en `estado-resultados-calc.ts`), salvo los meses
 * cerrados, que salen de la foto guardada: la materia prima usa el costo vigente del producto, así que en vivo un mes viejo cambia.
 *  - Ventas/MP/unidades/m³: `getFacturacionTest` (líneas de factura de ambas empresas con el costo de cada producto) + las
 *    ventas de Materia Prima, que esa pestaña no incluye.
 *  - Costos: `account.analytic.line` del mes agrupadas por cuenta, sector (planes analíticos) y empresa.
 */

/** Planes analíticos de Odoo en el orden en que se toma el sector (el primero con valor), igual que el Excel de Anto. */
const PLANES: { campo: string; plan: string }[] = [
  { campo: 'account_id', plan: 'PRODUCCION' },
  { campo: 'x_plan12_id', plan: 'LOGISTICA' },
  { campo: 'x_plan15_id', plan: 'ADMINISTRACION' },
  { campo: 'x_plan16_id', plan: 'DISEÑO' },
  { campo: 'x_plan17_id', plan: 'COMPRAS' },
  { campo: 'x_plan18_id', plan: 'COMERCIAL' },
];

export interface DetalleVenta {
  un: Un;
  categoria: string;
  lineas: number;
  unidades: number;
  ventas: number;
  flete: number;
  mp: number;
}

export interface DetalleCosto {
  destino: Destino;
  cuenta: string;
  sector: string;
  plan: string;
  empresa: string;
  /** En positivo (costo). */
  importe: number;
  /** Cómo quedó repartido entre las unidades (positivo = costo). */
  porUn: PorUn;
  reparto: Reparto | null;
  motivo: string;
}

export interface MesEr {
  periodo: string;
  sumas: SumasEr;
  ventas: DetalleVenta[];
  costos: DetalleCosto[];
  /** % de reparto del mes (para el hover). */
  pctFacturacion: Record<Un4, number>;
  pctM3: Record<Un4, number>;
  pctDesperdicio: number;
  avisos: string[];
  /** Quién y cuándo cerró el mes; ausente = abierto, se calcula en vivo. */
  cierre?: InfoCierre;
}

export interface EstadoResultados {
  anio: number;
  /** «M0»…«M11», «Q1»…«Q4» o «ACU». */
  clave: string;
  meses: string[];
  lineas: LineaEr[];
  ventas: DetalleVenta[];
  costos: DetalleCosto[];
  pctFacturacion: Record<Un4, number>;
  pctM3: Record<Un4, number>;
  avisos: string[];
  /** Cierre de cada mes del período; null = abierto. */
  cierres?: Record<string, InfoCierre | null>;
  generado: string;
}

type M2o = [number, string] | false;
const nombre = (v: unknown) => (Array.isArray(v) ? String((v as [number, string])[1]) : '');

function siguienteMes(periodo: string): string {
  const [y, m] = periodo.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

async function ventasMateriaPrima(periodo: string): Promise<{ ventas: number; lineas: number }> {
  const g = await readGroup({
    model: 'account.move.line',
    domain: [
      ['parent_state', '=', 'posted'],
      ['display_type', '=', 'product'],
      ['move_type', 'in', ['out_invoice', 'out_refund']],
      ['product_id.categ_id.complete_name', '=ilike', 'Materia Prima%'],
      ['invoice_date', '>=', `${periodo}-01`],
      ['invoice_date', '<', `${siguienteMes(periodo)}-01`],
    ],
    fields: ['balance'],
    groupBy: ['company_id'],
    lazy: false,
  });
  // balance: las ventas vienen en negativo (crédito) y las notas de crédito en positivo.
  return { ventas: g.reduce((s, x) => s - (Number(x.balance) || 0), 0), lineas: g.reduce((s, x) => s + (Number(x.__count) || 0), 0) };
}

async function lineasAnaliticas(periodo: string) {
  const grupos = await readGroup({
    model: 'account.analytic.line',
    domain: [
      ['date', '>=', `${periodo}-01`],
      ['date', '<', `${siguienteMes(periodo)}-01`],
      ['general_account_id', '!=', false],
    ],
    fields: ['amount'],
    groupBy: ['general_account_id', 'company_id', ...PLANES.map((p) => p.campo)],
    lazy: false,
  });
  return grupos.map((g) => {
    const plan = PLANES.find((p) => g[p.campo] && (g[p.campo] as M2o));
    return {
      cuenta: nombre(g.general_account_id),
      empresa: nombre(g.company_id),
      sector: plan ? nombre(g[plan.campo]) : '',
      plan: plan?.plan ?? '',
      amount: Number(g.amount) || 0,
    };
  });
}

async function calcularMes(periodo: string, pctDesperdicio: number): Promise<MesEr> {
  const [fac, mpVentas, analiticas] = await Promise.all([getFacturacionTest(periodo, 'odoo'), ventasMateriaPrima(periodo), lineasAnaliticas(periodo)]);
  const s = sumasVacias();
  const avisos: string[] = [];

  // --- Ventas, materia prima, unidades y m³ ---
  const porCategoria = new Map<string, DetalleVenta>();
  let sinCosto = 0;
  let fueraDeUn = 0;
  for (const f of fac.filas) {
    const un = unDeCategoria(f.categoria);
    if (!un) {
      fueraDeUn += f.montoSinFlete;
      continue;
    }
    const d = porCategoria.get(f.categoria) ?? { un, categoria: f.categoria, lineas: 0, unidades: 0, ventas: 0, flete: 0, mp: 0 };
    porCategoria.set(f.categoria, d);
    d.lineas++;
    if (un === 'otros' && esProductoFlete(f.producto)) {
      s.flete.otros += f.montoSinFlete + f.recargo;
      d.flete += f.montoSinFlete + f.recargo;
      continue;
    }
    const unidades = un === 'living' ? (f.unidadEq ?? 0) : un === 'otros' ? 0 : f.cantidad;
    const flete = un === 'block' ? 0 : f.recargo;
    const ventas = f.montoSinFlete;
    const mp = un === 'otros' ? 0 : (f.costoContribMp ?? 0);
    if (un !== 'otros' && f.costoContribMp === null) sinCosto++;
    s.unidades[un] += unidades;
    s.ventas[un] += ventas;
    s.flete[un] += flete;
    s.mp[un] += mp;
    s.m3[un] += f.volumen * f.cantidad;
    d.unidades += unidades;
    d.ventas += ventas;
    d.flete += flete;
    d.mp += mp;
  }
  if (mpVentas.lineas > 0) {
    s.ventas.otros += mpVentas.ventas;
    porCategoria.set('Materia Prima', { un: 'otros', categoria: 'Materia Prima', lineas: mpVentas.lineas, unidades: 0, ventas: mpVentas.ventas, flete: 0, mp: 0 });
  }
  if (sinCosto > 0) avisos.push(`${sinCosto} líneas de factura sin costo de materia prima: suman 0 en Materia prima.`);
  if (Math.abs(fueraDeUn) >= 1) avisos.push(`Ventas de categorías que no son de ninguna unidad: $ ${Math.round(fueraDeUn).toLocaleString('es-AR')} (no entran).`);

  for (const u of UNS4) if (u !== 'reventa') s.desperdicio[u] = (s.mp[u] * pctDesperdicio) / 100;

  // --- Costos (líneas analíticas) ---
  const pctF = porcentajes4(s.ventas);
  const pctM3 = porcentajes4(s.m3);
  const m3Logistica = { ...s.m3, block: 0 };
  const pctM3Log = porcentajes4(m3Logistica);
  const pctDe = (r: Reparto | null): Record<Un4, number> => (r === 'metros_cubicos' ? pctM3 : r === 'masa_salarial' ? MASA_SALARIAL : pctF);

  const costos: DetalleCosto[] = [];
  for (const l of analiticas) {
    const c = clasificar(l, periodo);
    const importe = -l.amount;
    let porUn: PorUn = ceroUn();
    if (c.destino === 'mod' && c.directo) {
      porUn[c.directo] = importe;
      s.mod[c.directo] += importe;
    } else if (c.destino === 'moi') {
      porUn = repartir(importe, pctF);
      for (const u of UNS) s.moiRepartido[u] += porUn[u];
    } else if (c.destino === 'logistica') {
      porUn = repartir(importe, pctM3Log);
      for (const u of UNS) s.logisticaRepartido[u] += porUn[u];
    } else if (c.destino === 'intereses') {
      // Ingreso (amount positivo): se resta del costo fijo.
      porUn = repartir(l.amount, pctF);
      for (const u of UNS) s.interesesRepartido[u] += porUn[u];
      porUn = Object.fromEntries(UNS.map((u) => [u, -porUn[u]])) as PorUn;
    } else if (c.destino === 'costo_fijo') {
      if (c.directo) {
        porUn[c.directo] = importe;
        s.cfDirecto[c.directo] += importe;
      } else {
        porUn = repartir(importe, pctDe(c.reparto));
        const destino = c.reparto === 'metros_cubicos' ? s.cfM3Repartido : c.reparto === 'masa_salarial' ? s.cfDirecto : s.cfFacturacionRepartido;
        for (const u of UNS) destino[u] += porUn[u];
      }
    }
    costos.push({ destino: c.destino, cuenta: l.cuenta, sector: l.sector, plan: l.plan, empresa: l.empresa, importe: c.destino === 'intereses' ? -l.amount : importe, porUn, reparto: c.reparto, motivo: c.motivo });
  }

  return {
    periodo,
    sumas: s,
    ventas: [...porCategoria.values()],
    costos,
    pctFacturacion: pctF,
    pctM3,
    pctDesperdicio,
    avisos,
  };
}

const TTL_PASADO = 10 * 60_000;
const TTL_ACTUAL = 2 * 60_000;

/** El mes calculado con los datos de Odoo de hoy, esté cerrado o no. */
export function getMesErVivo(periodo: string): Promise<MesEr> {
  const actual = getArgentinaTodayIso().slice(0, 7);
  return withTtlCache(`estado-resultados:mes:${periodo}`, periodo >= actual ? TTL_ACTUAL : TTL_PASADO, async () => {
    const pct = PCT_DESPERDICIO[periodo];
    const mes = await calcularMes(periodo, pct ?? 0);
    if (pct === undefined) mes.avisos.push('Este mes no tiene % de desperdicio cargado: el desperdicio da 0.');
    return mes;
  });
}

/** El mes cerrado sale de su foto; el abierto, en vivo. */
export async function getMesEr(periodo: string): Promise<MesEr> {
  const foto = await withTtlCache(`er-cierre:${periodo}`, 30_000, () => leerCierreEr(periodo));
  return foto ? { ...foto.datos, cierre: foto.cierre } : getMesErVivo(periodo);
}

function agruparCostos(costos: DetalleCosto[]): DetalleCosto[] {
  const m = new Map<string, DetalleCosto>();
  for (const c of costos) {
    const k = `${c.destino}|${codigoCuenta(c.cuenta)}|${c.cuenta}|${c.sector}|${c.empresa}`;
    const e = m.get(k);
    if (!e) {
      m.set(k, { ...c, porUn: { ...c.porUn } });
      continue;
    }
    e.importe += c.importe;
    for (const u of UNS) e.porUn[u] += c.porUn[u];
  }
  return [...m.values()];
}

function agruparVentas(v: DetalleVenta[]): DetalleVenta[] {
  const m = new Map<string, DetalleVenta>();
  for (const d of v) {
    const e = m.get(d.categoria);
    if (!e) m.set(d.categoria, { ...d });
    else {
      e.lineas += d.lineas;
      e.unidades += d.unidades;
      e.ventas += d.ventas;
      e.flete += d.flete;
      e.mp += d.mp;
    }
  }
  return [...m.values()];
}

/** Clave de período como en Gerencia: «M0»…«M11» (un mes), «Q1»…«Q4» (trimestre) o «ACU» (enero al último mes vencido). Trimestre y acumulado no suman el mes en curso. */
export type ClavePeriodo = string;
export const esClavePeriodo = (p: string) => /^(M([0-9]|1[01])|Q[1-4]|ACU)$/.test(p);

/** Meses del año que ya empezaron (todo el año si es pasado). */
export function mesesConDatos(anio: number): number {
  const hoy = getArgentinaTodayIso();
  const y = Number(hoy.slice(0, 4));
  return anio < y ? 12 : anio > y ? 0 : Number(hoy.slice(5, 7));
}

const mesIso = (anio: number, i: number) => `${anio}-${String(i + 1).padStart(2, '0')}`;

function mesesDeClave(anio: number, clave: ClavePeriodo): number[] {
  if (clave.startsWith('M')) return [Number(clave.slice(1))];
  const n = mesesCerrados(anio, getArgentinaTodayIso());
  if (clave === 'ACU') return Array.from({ length: n }, (_, i) => i);
  const q = Number(clave.slice(1)) - 1;
  return [q * 3, q * 3 + 1, q * 3 + 2].filter((i) => i < n);
}

async function leerMeses(meses: string[]): Promise<MesEr[]> {
  // De a tres meses a la vez: cada mes ya pide varias consultas en paralelo a Odoo.
  const datos: MesEr[] = [];
  for (let i = 0; i < meses.length; i += 3) datos.push(...(await Promise.all(meses.slice(i, i + 3).map(getMesEr))));
  return datos;
}

/** ER de un mes, un trimestre o el acumulado del año (suma pesos y recalcula los %: no promedia %). */
export async function getEstadoResultados(anio: number, clave: ClavePeriodo): Promise<EstadoResultados> {
  const meses = mesesDeClave(anio, clave).map((i) => mesIso(anio, i));
  const datos = await leerMeses(meses);
  const sumas = datos.reduce((a, d) => sumarSumas(a, d.sumas), sumasVacias());
  const uno = datos.length === 1;
  return {
    anio,
    clave,
    meses,
    lineas: armarLineas(sumas),
    ventas: agruparVentas(datos.flatMap((d) => d.ventas)).sort((a, b) => UNS.indexOf(a.un) - UNS.indexOf(b.un) || b.ventas - a.ventas),
    costos: agruparCostos(datos.flatMap((d) => d.costos)).sort((a, b) => b.importe - a.importe),
    pctFacturacion: uno ? datos[0]!.pctFacturacion : porcentajes4(sumas.ventas),
    pctM3: uno ? datos[0]!.pctM3 : porcentajes4(sumas.m3),
    avisos: [...new Set(datos.flatMap((d) => (uno ? d.avisos : d.avisos.map((a) => `${d.periodo}: ${a}`))))],
    cierres: Object.fromEntries(datos.map((d) => [d.periodo, d.cierre ?? null])),
    generado: new Date().toISOString(),
  };
}

export interface MesSerie {
  mes: string;
  enCurso: boolean;
  cerrado?: boolean;
  ventas: number;
  pctContrib: number | null;
  ganancia: number;
  pctRent: number | null;
}

/** Resumen de cada mes del año que ya empezó (para las barras de la cabecera) y el acumulado a mes vencido. */
export async function getSerieEr(anio: number): Promise<{ anio: number; meses: MesSerie[]; acumulado: Omit<MesSerie, 'mes' | 'enCurso' | 'cerrado'> & { hasta: number } }> {
  const n = mesesConDatos(anio);
  const hoy = getArgentinaTodayIso();
  const actual = hoy.slice(0, 7);
  const cerrados = mesesCerrados(anio, hoy);
  const datos = await leerMeses(Array.from({ length: n }, (_, i) => mesIso(anio, i)));
  const resumen = (s: SumasEr) => {
    const l = Object.fromEntries(armarLineas(s).map((x) => [x.clave, x.valores.total]));
    const ventas = l.ventas ?? 0;
    return { ventas, pctContrib: ventas ? (l.pct_contrib ?? null) : null, ganancia: l.ganancia ?? 0, pctRent: ventas ? (l.pct_rent ?? null) : null };
  };
  return {
    anio,
    meses: datos.map((d) => ({ mes: d.periodo, enCurso: d.periodo === actual, cerrado: !!d.cierre, ...resumen(d.sumas) })),
    acumulado: { hasta: cerrados - 1, ...resumen(datos.slice(0, cerrados).reduce((a, d) => sumarSumas(a, d.sumas), sumasVacias())) },
  };
}
