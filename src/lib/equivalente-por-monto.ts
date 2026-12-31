/**
 * «Total equivalente en sillones» calculado por MONTO (Ventas y Facturación de Gerencia General).
 *
 * Cada categoría (sillones, colchones, block, reventa) se pasa a unidades equivalentes de sillón dividiendo su monto en $
 * por el ticket objetivo de un sillón. El ticket es fijo: sale del objetivo cargado en la planilla de Odoo (consensuado $ ÷
 * unidades del plan de venta, misma cuenta que el índice a mix constante), no del ticket real del período. Así entran todas
 * las categorías (la reventa también) y el total solo se mueve por lo que se vende, no por el precio.
 */

export const CATEGORIAS_EQ = ['sillones', 'colchones', 'block', 'reventa'] as const;
export type CategoriaEq = (typeof CATEGORIAS_EQ)[number];
export type PorCategoria<T> = Record<CategoriaEq, T>;

/** La reventa entra en el total equivalente recién desde este año: el plan 2026 no la contempla (criterio de Gerencia). */
export const ANIO_EQ_CON_REVENTA = 2027;

export function reventaSumaAlEq(year: number): boolean {
  return year >= ANIO_EQ_CON_REVENTA;
}

/**
 * Ticket objetivo de cada mes = consensuado en $ del mes ÷ unidades del plan de venta del mes. Si un mes no tiene plan o
 * consensuado, se usa el ticket del año completo (Σ $ ÷ Σ unidades de los meses que sí lo tienen). 0 si no hay ningún mes.
 */
export function ticketsObjetivo(pesos: number[], plan: number[]): number[] {
  let sumaPesos = 0;
  let sumaPlan = 0;
  for (let i = 0; i < 12; i++) {
    if ((pesos[i] ?? 0) > 0 && (plan[i] ?? 0) > 0) {
      sumaPesos += pesos[i]!;
      sumaPlan += plan[i]!;
    }
  }
  const anual = sumaPlan > 0 ? sumaPesos / sumaPlan : 0;
  return Array.from({ length: 12 }, (_, i) => ((pesos[i] ?? 0) > 0 && (plan[i] ?? 0) > 0 ? pesos[i]! / plan[i]! : anual));
}

/** Monto ÷ ticket de sillón, mes a mes (0 si el mes no tiene ticket). */
export function eqMensual(montos: number[], ticketSillon: number[]): number[] {
  return Array.from({ length: 12 }, (_, i) => ((ticketSillon[i] ?? 0) > 0 ? (montos[i] ?? 0) / ticketSillon[i]! : 0));
}

/** Total equivalente en sillones por mes: Σ de las cuatro categorías (monto ÷ ticket objetivo de sillón). */
export function totalEqMensual(montos: PorCategoria<number[]>, ticketSillon: number[]): number[] {
  const porCat = CATEGORIAS_EQ.map((c) => eqMensual(montos[c], ticketSillon));
  return Array.from({ length: 12 }, (_, i) => porCat.reduce((s, m) => s + (m[i] ?? 0), 0));
}

/** Equivalente en sillones de UNA categoría para los meses elegidos. */
export function eqDelPeriodo(montos: number[], ticketSillon: number[], idxs: number[]): number {
  const m = eqMensual(montos, ticketSillon);
  return idxs.reduce((s, i) => s + (m[i] ?? 0), 0);
}

export interface FilaIngresoTicket {
  clave: CategoriaEq;
  /** Unidades del período (sillones en UE, colchones y reventa en unidades, block en kg). */
  unidades: number;
  /** Ingreso $ del período. */
  ingreso: number;
  /** Ingreso ÷ ticket objetivo de sillón: lo que esa categoría aporta al total equivalente. */
  eq: number;
  /** Ingreso ÷ unidades; null si no hubo unidades. */
  ticketReal: number | null;
  /** Ticket objetivo de la planilla. En varios meses, promedio ponderado por las unidades vendidas de cada mes; null si no hay. */
  ticketObjetivo: number | null;
}

/** Una fila por categoría con ingreso, ticket promedio, ticket objetivo y equivalente en sillones, para los meses elegidos. */
export function filasIngresoTicket(
  datos: { unidades: PorCategoria<number[]>; ingreso: PorCategoria<number[]>; ticketObjetivo: PorCategoria<number[]> },
  idxs: number[],
): FilaIngresoTicket[] {
  const ticketSillon = datos.ticketObjetivo.sillones;
  return CATEGORIAS_EQ.map((clave) => {
    const unidades = idxs.reduce((s, i) => s + (datos.unidades[clave][i] ?? 0), 0);
    const ingreso = idxs.reduce((s, i) => s + (datos.ingreso[clave][i] ?? 0), 0);
    const valuado = idxs.reduce((s, i) => s + (datos.unidades[clave][i] ?? 0) * (datos.ticketObjetivo[clave][i] ?? 0), 0);
    return {
      clave,
      unidades,
      ingreso,
      eq: eqDelPeriodo(datos.ingreso[clave], ticketSillon, idxs),
      ticketReal: unidades > 0 ? ingreso / unidades : null,
      ticketObjetivo: unidades > 0 && valuado > 0 ? valuado / unidades : null,
    };
  });
}
