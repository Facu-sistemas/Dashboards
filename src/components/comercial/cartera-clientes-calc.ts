import type { CarteraClientesData, CarteraRecord } from '@/lib/odoo/cartera-clientes';

export type Estado = 'Activo' | 'Dormido' | 'Perdido' | 'Nuevo';
export type Categoria = 'A' | 'B' | 'C';
export type ParetoMode = '6' | '12' | 'ytd' | 'all';

export interface Controles {
  cutoffStr: string;
  periodoActivo: number;
  montoMinimo: number;
  umbralDormido: number;
  paretoMode: ParetoMode;
  compareDays: number;
}

export const CONTROLES_DEFAULT: Omit<Controles, 'cutoffStr'> = {
  periodoActivo: 90,
  montoMinimo: 1_000_000,
  umbralDormido: 180,
  paretoMode: '12',
  compareDays: 365,
};

/** "Hoy" en horario argentino (UTC-3 fijo) — mismo criterio que el resto del dashboard, sin depender de la zona horaria del navegador. Es el default y el tope del control "Fecha de corte". */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}

export interface ClienteStat {
  ci: number;
  lastDate: string;
  firstDate: string;
  daysSince: number;
  paretoTotal: number;
  activoWindowTotal: number;
  nOrdersTotal: number;
  estado: Estado;
  isNew: boolean;
  esActivoRentable: boolean;
  vendor: number;
  cat: Categoria;
}

export interface Snapshot {
  clientStats: ClienteStat[];
  byCi: Map<number, ClienteStat>;
  totalSales: number;
  pStart: string;
}

const dstr = (d: Date) => d.toISOString().slice(0, 10);
const parseD = (s: string) => new Date(s + 'T00:00:00');
export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86400000);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** Keeps only records whose company is in `companyIdxs` — applied before `groupByClient` so every downstream calc (snapshot, Pareto, ISC) reflects just the selected company/companies. */
export function filterRecordsByCompanies(records: CarteraRecord[], companyIdxs: Set<number>): CarteraRecord[] {
  return records.filter((r) => companyIdxs.has(r[5]));
}

/** Groups raw records by client, sorted ascending by date — built once per dataset. */
export function groupByClient(records: CarteraRecord[]): Map<number, CarteraRecord[]> {
  const byClient = new Map<number, CarteraRecord[]>();
  for (const r of records) {
    if (!byClient.has(r[0])) byClient.set(r[0], []);
    byClient.get(r[0])!.push(r);
  }
  for (const arr of byClient.values()) arr.sort((a, b) => (a[1] < b[1] ? -1 : 1));
  return byClient;
}

function paretoWindowStart(cutoffStr: string, mode: ParetoMode, minDate: string): string {
  if (mode === 'all') return minDate;
  if (mode === 'ytd') return cutoffStr.slice(0, 4) + '-01-01';
  const cutoff = parseD(cutoffStr);
  const start = new Date(cutoff);
  start.setMonth(start.getMonth() - parseInt(mode, 10));
  return dstr(start);
}

export function computeSnapshot(
  byClient: Map<number, CarteraRecord[]>,
  minDate: string,
  cutoffStr: string,
  periodoActivo: number,
  montoMinimo: number,
  umbralDormido: number,
  paretoMode: ParetoMode
): Snapshot {
  const cutoff = parseD(cutoffStr);
  const pStart = paretoWindowStart(cutoffStr, paretoMode, minDate);

  const clientStats: Omit<ClienteStat, 'cat'>[] = [];
  for (const [ci, arr] of byClient.entries()) {
    const upTo = arr.filter((r) => r[1] <= cutoffStr);
    if (upTo.length === 0) continue;
    const lastDate = upTo[upTo.length - 1]![1];
    const firstDate = upTo[0]![1];
    const daysSince = daysBetween(parseD(lastDate), cutoff);
    const daysSinceFirst = daysBetween(parseD(firstDate), cutoff);

    let paretoTotal = 0;
    let activoWindowTotal = 0;
    let nOrdersTotal = 0;
    for (const r of upTo) {
      nOrdersTotal += r[4];
      if (r[1] >= pStart) paretoTotal += r[2];
      if (daysBetween(parseD(r[1]), cutoff) <= periodoActivo) activoWindowTotal += r[2];
    }

    const isNew = daysSinceFirst <= periodoActivo;
    let estado: Estado;
    if (isNew) estado = 'Nuevo';
    else if (daysSince <= periodoActivo) estado = 'Activo';
    else if (daysSince <= umbralDormido) estado = 'Dormido';
    else estado = 'Perdido';

    const esActivoRentable = daysSince <= periodoActivo && activoWindowTotal >= montoMinimo;

    clientStats.push({
      ci,
      lastDate,
      firstDate,
      daysSince,
      paretoTotal,
      activoWindowTotal,
      nOrdersTotal,
      estado,
      isNew,
      esActivoRentable,
      vendor: upTo[upTo.length - 1]![3],
    });
  }

  const withSales = clientStats.filter((c) => c.paretoTotal > 0).sort((a, b) => b.paretoTotal - a.paretoTotal);
  const totalSales = withSales.reduce((s, c) => s + c.paretoTotal, 0);
  const catByCi = new Map<number, Categoria>();
  let cum = 0;
  for (const c of withSales) {
    cum += c.paretoTotal;
    const share = totalSales > 0 ? cum / totalSales : 1;
    catByCi.set(c.ci, share <= 0.8 ? 'A' : share <= 0.95 ? 'B' : 'C');
  }

  const withCat: ClienteStat[] = clientStats.map((c) => ({ ...c, cat: catByCi.get(c.ci) ?? 'C' }));
  const byCi = new Map(withCat.map((c) => [c.ci, c]));
  return { clientStats: withCat, totalSales, pStart, byCi };
}

/** Clientes con recencia + monto mínimo ("Activo Rentable") en estado Activo o Nuevo — el "Cliente Activo" oficial del tablero. */
export function activosRentables(snap: Snapshot): ClienteStat[] {
  return snap.clientStats.filter((c) => (c.estado === 'Activo' || c.estado === 'Nuevo') && c.esActivoRentable);
}

/* ================= ISC ================= */

const ISC_WEIGHTS: Record<string, number> = {
  AA: 100, AB: 60, AC: 30,
  DA: 50, DB: 20, DC: 10,
  NA: 100, NB: 60, NC: 30,
  Amax: 100, Bmax: 60, Cmax: 30,
};
export const ISC_TARGET = 0.8;

export function isc(snap: Snapshot): number {
  let score = 0;
  let max = 0;
  for (const c of snap.clientStats) {
    max += ISC_WEIGHTS[c.cat + 'max']!;
    if (c.estado === 'Perdido') continue;
    score += ISC_WEIGHTS[c.estado[0] + c.cat] ?? 0;
  }
  return max > 0 ? score / max : 0;
}

/* ================= movimiento ================= */

export type Movimiento = 'Recuperado' | 'Nuevo (primera compra)' | 'Caído' | 'Sin cambio' | 'Sin comparación';

export function computeMovimiento(c: ClienteStat, prevByCi: Map<number, ClienteStat>): Movimiento {
  const p = prevByCi.get(c.ci);
  const wasActive = !!p && (p.estado === 'Activo' || p.estado === 'Nuevo');
  const isActive = c.estado === 'Activo' || c.estado === 'Nuevo';

  if (!p) return c.estado === 'Nuevo' ? 'Nuevo (primera compra)' : 'Sin comparación';
  if (!wasActive && isActive) return 'Recuperado';
  if (wasActive && !isActive) return 'Caído';
  if (c.estado === 'Nuevo') return 'Nuevo (primera compra)';
  return 'Sin cambio';
}

/* ================= matriz de movimientos de clientes activos ================= */

export type TipoMov = 'altas' | 'react' | 'bdorm' | 'bperd';

export interface MovimientoMes {
  key: string; // YYYY-MM
  mes: number; // 0 = enero
  label: string; // "Julio", "Diciembre (al 7/12)"
  openDs: string; // cierre del mes anterior = inicio de este
  closeDs: string; // fin de mes, o la fecha de corte si es el mes en curso
  parcial: boolean;
  inicio: number;
  cierre: number;
  neto: number;
  ids: Record<TipoMov, number[]>;
  snapOpen: Snapshot;
  snapClose: Snapshot;
}

export const MESES_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function endOfMonthIso(year: number, monthIdx: number): string {
  return dstr(new Date(Date.UTC(year, monthIdx + 1, 0)));
}

interface FinDeMes {
  key: string;
  m: number;
  ds: string;
  parcial: boolean;
}

/** Cierre del mes `total` (año × 12 + mes): su último día, o la fecha de corte si es el mes en curso. */
function finDeMes(total: number, cutoffStr: string): FinDeMes {
  const y = Math.floor(total / 12);
  const m = total % 12;
  const eom = endOfMonthIso(y, m);
  const parcial = eom > cutoffStr;
  return { key: `${y}-${String(m + 1).padStart(2, '0')}`, m, ds: parcial ? cutoffStr : eom, parcial };
}

const indiceMes = (ds: string) => Number(ds.slice(0, 4)) * 12 + Number(ds.slice(5, 7)) - 1;

/** Clientes que cumplen la regla de activo a una fecha (misma regla que `activosRentables`, sin calcular el resto del snapshot). */
function activosAl(byClient: Map<number, CarteraRecord[]>, ds: string, periodoActivo: number, montoMinimo: number): Set<number> {
  const desde = dstr(addDays(parseD(ds), -periodoActivo));
  const out = new Set<number>();
  for (const [ci, arr] of byClient) {
    const enVentana = arr.filter((r) => r[1] >= desde && r[1] <= ds);
    if (enVentana.length > 0 && enVentana.reduce((s, r) => s + r[2], 0) >= montoMinimo) out.add(ci);
  }
  return out;
}

/**
 * Movimientos de clientes activos entre cierres de mes consecutivos (`ends` arranca con el cierre anterior al primer mes pedido).
 * "Activo" = `activosRentables` (mismo criterio que el resto del tablero) medido al cierre de cada mes;
 * el mes en curso cierra en la fecha de corte. Así `inicio + altas + reactivados − los que dejan de ser activos = cierre` se cumple siempre.
 *  - Alta: entró y es la primera vez que cumple la regla (no fue activo en ningún cierre anterior). Se miran los cierres desde que hay
 *    un período activo completo de historial: los pedidos de Odoo arrancan en 05/2025, así que el primero es el de 08/2025.
 *  - Reactivado: entró y ya había sido activo en un cierre anterior.
 *  - Dejan de ser activos: salieron (pasó el período activo sin comprar o quedaron bajo el monto mínimo).
 *  - Pasan a perdido: al cierre están "Perdido" y al inicio no lo estaban (no resta activos: ya habían salido).
 * Se omiten los meses cuyo inicio cae antes del período de calentamiento (`umbralDormido` días desde la 1ª compra del dataset).
 */
function movimientosEntre(byClient: Map<number, CarteraRecord[]>, minDate: string, controles: Controles, ends: FinDeMes[]): MovimientoMes[] {
  const warmupEnd = dstr(addDays(parseD(minDate), controles.umbralDormido));
  const historialCompleto = dstr(addDays(parseD(minDate), controles.periodoActivo));

  const snapAt = new Map<string, Snapshot>();
  const snapOf = (ds: string) => {
    let s = snapAt.get(ds);
    if (!s) {
      s = computeSnapshot(byClient, minDate, ds, controles.periodoActivo, controles.montoMinimo, controles.umbralDormido, controles.paretoMode);
      snapAt.set(ds, s);
    }
    return s;
  };

  // Clientes que ya fueron activos en algún cierre, acumulado a medida que avanzan los meses.
  const yaActivos = new Set<number>();
  let siguiente = indiceMes(minDate);
  const acumularHasta = (ds: string) => {
    for (; siguiente <= indiceMes(ds); siguiente++) {
      const fin = endOfMonthIso(Math.floor(siguiente / 12), siguiente % 12);
      if (fin > historialCompleto) for (const ci of activosAl(byClient, fin, controles.periodoActivo, controles.montoMinimo)) yaActivos.add(ci);
    }
  };

  const out: MovimientoMes[] = [];
  for (let k = 1; k < ends.length; k++) {
    const prev = ends[k - 1]!;
    const cur = ends[k]!;
    if (prev.ds < minDate || prev.ds < warmupEnd) continue;
    acumularHasta(prev.ds);
    const snapOpen = snapOf(prev.ds);
    const snapClose = snapOf(cur.ds);
    const openSet = new Set(activosRentables(snapOpen).map((c) => c.ci));
    const closeSet = new Set(activosRentables(snapClose).map((c) => c.ci));

    const altas: number[] = [];
    const react: number[] = [];
    for (const ci of closeSet) {
      if (!openSet.has(ci)) (yaActivos.has(ci) ? react : altas).push(ci);
    }
    const bdorm = [...openSet].filter((ci) => !closeSet.has(ci));
    const bperd = snapClose.clientStats
      .filter((c) => c.estado === 'Perdido' && snapOpen.byCi.get(c.ci)?.estado !== 'Perdido')
      .map((c) => c.ci);

    out.push({
      key: cur.key,
      mes: cur.m,
      label: cur.parcial ? `${MESES_ES[cur.m]} (al ${Number(cur.ds.slice(8, 10))}/${Number(cur.ds.slice(5, 7))})` : MESES_ES[cur.m]!,
      openDs: prev.ds,
      closeDs: cur.ds,
      parcial: cur.parcial,
      inicio: openSet.size,
      cierre: closeSet.size,
      neto: closeSet.size - openSet.size,
      ids: { altas, react, bdorm, bperd },
      snapOpen,
      snapClose,
    });
  }
  return out;
}

/** Últimos 12 meses terminando en el mes de la fecha de corte (lo usa el tablero central). */
export function movimientosMensuales(byClient: Map<number, CarteraRecord[]>, minDate: string, controles: Controles): MovimientoMes[] {
  const ult = indiceMes(controles.cutoffStr);
  return movimientosEntre(byClient, minDate, controles, Array.from({ length: 13 }, (_, i) => finDeMes(ult - 12 + i, controles.cutoffStr)));
}

/** Meses de un año calendario, hasta el de la fecha de corte. Vacío si el año todavía no empezó. */
export function movimientosDelAnio(byClient: Map<number, CarteraRecord[]>, minDate: string, controles: Controles, anio: number): MovimientoMes[] {
  const ult = Math.min(anio * 12 + 11, indiceMes(controles.cutoffStr));
  const ends: FinDeMes[] = [];
  for (let t = anio * 12 - 1; t <= ult; t++) ends.push(finDeMes(t, controles.cutoffStr));
  return movimientosEntre(byClient, minDate, controles, ends);
}

export interface DetalleCliente {
  ci: number;
  /** Última compra hasta el cierre del mes. */
  fecha: string;
  dias: number;
  monto: number;
  vendor: number;
  /** Solo en los detalles de neto: qué movimiento hizo y si entra o sale. */
  mov?: string;
  entra?: boolean;
  /** Solo en compra puntual. */
  meses?: number;
}

const porMonto = (a: DetalleCliente, b: DetalleCliente) => b.monto - a.monto;

/** Filas del detalle al tocar un número de la matriz — sale directo del historial de compras de cada cliente. */
export function detalleMovimiento(m: MovimientoMes, tipo: TipoMov, byClient: Map<number, CarteraRecord[]>): DetalleCliente[] {
  const rows: DetalleCliente[] = [];
  for (const ci of m.ids[tipo]) {
    const st = m.snapClose.byCi.get(ci);
    if (!st) continue;
    let monto = st.activoWindowTotal;
    if (tipo === 'bdorm') monto = m.snapOpen.byCi.get(ci)?.activoWindowTotal ?? 0;
    else if (tipo === 'bperd') monto = (byClient.get(ci) ?? []).filter((r) => r[1] <= m.closeDs).reduce((s, r) => s + r[2], 0);
    rows.push({ ci, fecha: st.lastDate, dias: st.daysSince, monto, vendor: st.vendor });
  }
  return rows.sort(porMonto);
}

/** Los que entran y salen de activos en el mes, para el neto por vendedor. */
export function detalleNeto(m: MovimientoMes, byClient: Map<number, CarteraRecord[]>): DetalleCliente[] {
  const con = (tipo: TipoMov, mov: string, entra: boolean) => detalleMovimiento(m, tipo, byClient).map((r) => ({ ...r, mov, entra }));
  return [...con('altas', 'Entra: alta', true), ...con('react', 'Entra: reactivado', true), ...con('bdorm', 'Sale: deja de ser activo', false)];
}

/* ================= clientes A ================= */

/** Meses con compra que hacen falta, además de estar en el 80% de las ventas, para contar como cliente A. */
export const MESES_MIN_A = 4;

/** Meses calendario distintos con compras en los 12 meses anteriores a la última compra del cliente (a una fecha de corte). */
export function mesesConCompra(arr: CarteraRecord[], cutoffStr: string): number {
  const upTo = arr.filter((r) => r[1] <= cutoffStr);
  const ultima = upTo[upTo.length - 1]?.[1];
  if (!ultima) return 0;
  const desde = `${Number(ultima.slice(0, 4)) - 1}${ultima.slice(4)}`;
  return new Set(upTo.filter((r) => r[1] > desde).map((r) => r[1].slice(0, 7))).size;
}

/** Clientes dentro del 80% de las ventas que compraron en menos de `MESES_MIN_A` meses: no cuentan como A. */
export function compraPuntual(snap: Snapshot, byClient: Map<number, CarteraRecord[]>, cutoffStr: string): Set<number> {
  return new Set(snap.clientStats.filter((c) => c.cat === 'A' && mesesConCompra(byClient.get(c.ci) ?? [], cutoffStr) < MESES_MIN_A).map((c) => c.ci));
}

export type TipoA = 'entran' | 'dejaron' | 'menos' | 'comprando' | 'dormidos' | 'perdidos';

export interface GrupoAMes {
  key: string;
  mes: number;
  label: string;
  closeDs: string;
  inicio: number;
  cierre: number;
  neto: number;
  /** % de clientes A que compraron dentro del período activo; null si no hay clientes A. */
  pctComprando: number | null;
  filas: Record<TipoA, DetalleCliente[]>;
  puntuales: DetalleCliente[];
}

/**
 * Grupo A mes a mes. `movs` tiene que venir calculado con `paretoMode: '12'`: A = dentro del 80% de las ventas de 12 meses a cada cierre
 * y con compras en `MESES_MIN_A` meses o más. El que sale "dejó de comprar" si al cierre pasó el período activo; si sigue comprando, sale
 * porque otros lo superaron (o porque ya no llega a los meses mínimos). Las ventas de los que salen son las del inicio del mes.
 */
export function grupoAPorMes(movs: MovimientoMes[], byClient: Map<number, CarteraRecord[]>, controles: Controles): GrupoAMes[] {
  const grupos = new Map<string, { a: Set<number>; puntuales: Set<number> }>();
  const grupoDe = (snap: Snapshot, ds: string) => {
    let g = grupos.get(ds);
    if (!g) {
      const puntuales = compraPuntual(snap, byClient, ds);
      g = { puntuales, a: new Set(snap.clientStats.filter((c) => c.cat === 'A' && !puntuales.has(c.ci)).map((c) => c.ci)) };
      grupos.set(ds, g);
    }
    return g;
  };

  return movs.map((m) => {
    const open = grupoDe(m.snapOpen, m.openDs).a;
    const { a: close, puntuales } = grupoDe(m.snapClose, m.closeDs);
    const fila = (ci: number, snapMonto: Snapshot = m.snapClose): DetalleCliente => {
      const c = m.snapClose.byCi.get(ci)!;
      return { ci, fecha: c.lastDate, dias: c.daysSince, monto: snapMonto.byCi.get(ci)?.paretoTotal ?? 0, vendor: c.vendor };
    };
    const enA = [...close].map((ci) => fila(ci)).sort(porMonto);
    const salen = [...open].filter((ci) => !close.has(ci)).map((ci) => fila(ci, m.snapOpen)).sort(porMonto);
    const comprando = enA.filter((r) => r.dias <= controles.periodoActivo);
    return {
      key: m.key,
      mes: m.mes,
      label: m.label,
      closeDs: m.closeDs,
      inicio: open.size,
      cierre: close.size,
      neto: close.size - open.size,
      pctComprando: close.size > 0 ? (comprando.length / close.size) * 100 : null,
      filas: {
        entran: enA.filter((r) => !open.has(r.ci)),
        dejaron: salen.filter((r) => r.dias > controles.periodoActivo),
        menos: salen.filter((r) => r.dias <= controles.periodoActivo),
        comprando,
        dormidos: enA.filter((r) => r.dias > controles.periodoActivo && r.dias <= controles.umbralDormido),
        perdidos: enA.filter((r) => r.dias > controles.periodoActivo && r.dias > controles.umbralDormido),
      },
      puntuales: [...puntuales].map((ci) => ({ ...fila(ci), meses: mesesConCompra(byClient.get(ci) ?? [], m.closeDs) })).sort(porMonto),
    };
  });
}

export function detalleNetoA(g: GrupoAMes): DetalleCliente[] {
  const con = (tipo: TipoA, mov: string, entra: boolean) => g.filas[tipo].map((r) => ({ ...r, mov, entra }));
  return [...con('entran', 'Entra', true), ...con('dejaron', 'Sale: dejó de comprar', false), ...con('menos', 'Sale: pesa menos', false)];
}

/* ================= período y cumplimiento ================= */

export type ModoPeriodo = 'mes' | 'q1' | 'q2' | 'q3' | 'q4' | 'acum';

/** Meses (0 = enero) que abarca el período elegido. */
export function mesesDelPeriodo(modo: ModoPeriodo, mes: number): number[] {
  if (modo === 'mes') return [mes];
  if (modo === 'acum') return Array.from({ length: mes + 1 }, (_, i) => i);
  const q = Number(modo.slice(1)) - 1;
  return [q * 3, q * 3 + 1, q * 3 + 2];
}

/** Meta mensual de clientes A que compran, en %. Propuesta por Comercial; no está cargada en Odoo. */
export const META_A_PCT = 95;

/* ================= misc helpers ================= */

export function minMaxDate(records: CarteraRecord[]): { minDate: string; maxDate: string } {
  const dates = records.map((r) => r[1]).sort();
  return { minDate: dates[0] ?? '2025-01-01', maxDate: dates[dates.length - 1] ?? '2025-01-01' };
}

export function compareCutoff(cutoffStr: string, compareDays: number): string {
  return dstr(addDays(parseD(cutoffStr), -compareDays));
}

export type { CarteraClientesData, CarteraRecord };
