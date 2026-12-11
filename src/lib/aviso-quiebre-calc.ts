// Cálculo del nivel de aviso y de la fecha de quiebre de un insumo, con el stock y las órdenes de compra de HOY.
// Del plan de la foto semanal solo se toman parámetros que cambian despacio: consumo semanal, lead time y período de aviso.
//
//  - Se simula el stock día a día: baja con el consumo diario (consumo semanal / 7) y sube cuando llega cada orden de compra
//    en su fecha prevista. Las órdenes vencidas o sin fecha se consideran "atrasadas".
//  - quiebre_sin_atrasos: el stock llega a cero si las atrasadas NO llegan. quiebre_con_atrasos: si todas llegan hoy.
//  - Una compra nueva emitida hoy llega en `lead` días (compra_llega).
//    Rojo: aun con las atrasadas, el stock se termina antes de que llegue una compra nueva.
//    Naranja: hay órdenes atrasadas y, sin ellas, faltaría dentro del período de aviso: se evita solo si el proveedor entrega.
//    Amarillo: faltaría dentro del período de aviso, pero emitiendo la orden a tiempo se llega.
//    null: no falta dentro del período de aviso.
export type NivelAviso = 'rojo' | 'naranja' | 'amarillo';

export interface OcCalc {
  orden: string;
  prov: string;
  fecha: string | null;
  u: number;
}

export interface EntradaCalc {
  /** YYYY-MM-DD de hoy (hora Argentina). */
  hoy: string;
  stock: number;
  /** Consumo semanal en la unidad del stock. */
  consSem: number;
  leadDias: number;
  /** Período de aviso en días (según el origen del insumo). */
  ventanaDias: number;
  ocs: OcCalc[];
}

export interface SalidaCalc {
  nivel: NivelAviso | null;
  quiebre: string | null;
  quiebreSinAtrasos: string | null;
  quiebreConAtrasos: string | null;
  /** Día en que vuelve a haber stock después del quiebre (llega una compra), o null. */
  repone: string | null;
  compraLlega: string;
  emitirAntes: string | null;
  cobDias: number | null;
  atrasadas: OcCalc[];
  proximas: OcCalc[];
}

const MS = 864e5;
const t = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const dif = (a: string, b: string) => Math.round((t(a) - t(b)) / MS);
export const sumarDias = (iso: string, n: number) => new Date(t(iso) + n * MS).toISOString().slice(0, 10);

/** Días (desde hoy) hasta que el stock llega a cero; Infinity si no pasa. `llegadas` = [díaDesdeHoy, unidades]. */
function diasHastaQuiebre(stock: number, c: number, llegadas: [number, number][]): { dias: number; repone: number | null } {
  const ev = llegadas.slice().sort((a, b) => a[0] - b[0]);
  let cur = stock;
  let tt = 0;
  if (cur <= 0) {
    const r = ev.find(([, u]) => u > 0);
    return { dias: 0, repone: r ? r[0] : null };
  }
  if (c <= 0) return { dias: Infinity, repone: null };
  for (let i = 0; i < ev.length; i++) {
    const [d, u] = ev[i]!;
    if (cur - c * (d - tt) <= 0) return { dias: tt + cur / c, repone: d };
    cur -= c * (d - tt);
    tt = d;
    cur += u;
  }
  return { dias: tt + cur / c, repone: null };
}

export function calcularAviso(e: EntradaCalc): SalidaCalc {
  const c = e.consSem / 7;
  const atrasadas = e.ocs.filter((o) => !o.fecha || o.fecha < e.hoy);
  const proximas = e.ocs.filter((o) => o.fecha && o.fecha >= e.hoy);
  const prox: [number, number][] = proximas.map((o) => [dif(o.fecha!, e.hoy), o.u]);
  const atr: [number, number][] = atrasadas.map((o) => [0, o.u]);

  const sin = diasHastaQuiebre(e.stock, c, prox);
  const con = diasHastaQuiebre(e.stock, c, [...prox, ...atr]);
  const fecha = (d: number) => (Number.isFinite(d) ? sumarDias(e.hoy, Math.floor(d)) : null);
  const compraLlega = sumarDias(e.hoy, e.leadDias);

  let nivel: NivelAviso | null = null;
  // Rojo: aun con las atrasadas, el quiebre cae antes de que llegue una compra nueva (emitir antes de hoy = ya no se llega).
  if (Math.floor(con.dias) < e.leadDias) nivel = 'rojo';
  else if (Math.floor(sin.dias) <= e.ventanaDias) nivel = atrasadas.length ? 'naranja' : 'amarillo';

  const dQ = nivel === 'rojo' ? con.dias : sin.dias;
  const rep = nivel === 'rojo' ? con.repone : sin.repone;
  return {
    nivel,
    quiebre: fecha(dQ),
    quiebreSinAtrasos: fecha(sin.dias),
    quiebreConAtrasos: fecha(con.dias),
    repone: rep !== null && rep > 0 ? sumarDias(e.hoy, rep) : null,
    compraLlega,
    emitirAntes: nivel === 'amarillo' ? sumarDias(e.hoy, Math.floor(sin.dias) - e.leadDias) : null,
    cobDias: c > 0 ? Math.round((e.stock / c) * 10) / 10 : null,
    atrasadas,
    proximas,
  };
}
