/** Cálculos puros (sin Odoo) de los resolvers comerciales, aparte para poder probarlos. */

/** Total equivalente en sillones: sillones (UE) + colchones ÷ factor (+ block ÷ factor). Mismo criterio que Gerencia General. */
export function totalEquivalente(sillonesUE: number, colchonesCant: number, factorColchon: number, block = 0, factorBlock = 1): number {
  return sillonesUE + colchonesCant / factorColchon + (block ? block / factorBlock : 0);
}

/** a / b, o null si b no es positivo. */
export function razon(a: number, b: number): number | null {
  return b > 0 && Number.isFinite(a) && Number.isFinite(b) ? a / b : null;
}

/** Objetivo del mes prorrateado a los días hábiles transcurridos (mes cerrado: diasTranscurridos = diasTotal, no cambia nada). */
export function objetivoProrrateado(objetivoMensual: number, diasTranscurridos: number, diasTotal: number): number {
  return diasTotal > 0 ? objetivoMensual * (diasTranscurridos / diasTotal) : 0;
}

export interface CategoriaMix {
  nombre: string;
  /** Unidades del plan de venta del mes. */
  plan: number;
  /** Consensuado del mes en $ (= plan × ticket objetivo). */
  objetivoPesos: number;
  /** Ticket real del mes; null si no hubo ventas. */
  ticketReal: number | null;
}

/**
 * Índice a mix constante: las unidades del plan valuadas al ticket real ÷ las mismas unidades al ticket objetivo. Una
 * categoría sin plan, sin objetivo o sin ticket real queda afuera de los dos lados (si no, contaría como caída de precio).
 */
export function indiceMixConstante(categorias: CategoriaMix[]): { indice: number | null; real: number; objetivo: number; afuera: string[] } {
  let real = 0;
  let objetivo = 0;
  const afuera: string[] = [];
  for (const c of categorias) {
    if (c.plan > 0 && c.objetivoPesos > 0 && c.ticketReal !== null && c.ticketReal > 0) {
      real += c.plan * c.ticketReal;
      objetivo += c.objetivoPesos;
    } else afuera.push(c.nombre);
  }
  return { indice: razon(real, objetivo), real, objetivo, afuera };
}

/** Suma de |neto| por categoría: los ajustes positivos de una categoría no compensan los negativos de otra. */
export function difAbsolutaPorCategoria(netos: number[]): number {
  return netos.reduce((s, n) => s + Math.abs(n), 0);
}

/** Formato corto es-AR para el hover. */
export function fmtNum(n: number, dec = 0): string {
  return n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
export function fmtPesos(n: number): string {
  return `$${fmtNum(n)}`;
}
