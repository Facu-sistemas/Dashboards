/** Cálculos puros (sin Odoo) de los resolvers comerciales, aparte para poder probarlos. */
import type { CategoriaPesos, FacturacionGerenciaResult } from '@/lib/odoo/facturacion-gerencia';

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

/** Margen de alerta del índice (Tablero central y Facturación ($)): amarillo desde 95%. */
export const TOLERANCIA_INDICE_MIX = 0.05;

export interface IndiceMixFila {
  clave: CategoriaPesos;
  /** Unidades del plan, y esas unidades en $ al ticket objetivo y al real. Solo los meses que entran en la cuenta. */
  plan: number;
  objetivo: number;
  real: number;
  /** Meses del período que no entran (sin plan o sin ventas). */
  afuera: number;
}
export interface IndiceMixPeriodo {
  indice: number | null;
  real: number;
  objetivo: number;
  filas: IndiceMixFila[];
}

/** Índice a mix constante de uno o varios meses: cada mes se valúa con su plan y sus tickets, y se suman. */
export function indiceMixDelPeriodo(
  data: { real: Pick<FacturacionGerenciaResult['real'], 'categoriasAdm'>; objetivo: Pick<FacturacionGerenciaResult['objetivo'], 'planVenta' | 'sillonesPesos' | 'colchonesPesos' | 'blockPesos' | 'reventaPesos'> },
  idxs: number[],
): IndiceMixPeriodo {
  const filas = (['sillones', 'colchones', 'block', 'reventa'] as const).map((clave) => {
    const real = data.real.categoriasAdm[clave];
    const meses = idxs.map((i) => ({
      nombre: String(i),
      plan: data.objetivo.planVenta[clave][i] ?? 0,
      objetivoPesos: data.objetivo[`${clave}Pesos`][i] ?? 0,
      ticketReal: razon(real.neto[i] ?? 0, real.unidades[i] ?? 0),
    }));
    const r = indiceMixConstante(meses);
    const plan = meses.reduce((s, m) => s + (r.afuera.includes(m.nombre) ? 0 : m.plan), 0);
    return { clave, plan, objetivo: r.objetivo, real: r.real, afuera: r.afuera.length };
  });
  const real = filas.reduce((s, f) => s + f.real, 0);
  const objetivo = filas.reduce((s, f) => s + f.objetivo, 0);
  return { indice: razon(real, objetivo), real, objetivo, filas };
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
