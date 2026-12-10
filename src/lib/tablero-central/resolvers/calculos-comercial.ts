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

export interface DesvioFila {
  clave: CategoriaPesos;
  /** Unidades facturadas y unidades del plan prorrateadas a los días hábiles transcurridos. */
  unidades: number;
  planUnidades: number;
  /** Ticket real (con descuento, sin flete) y ticket objetivo. */
  ticketReal: number;
  ticketObjetivo: number;
  /** Facturado neto y objetivo prorrateado, en $. */
  real: number;
  objetivo: number;
  /** Lo que sumó o restó vender más o menos unidades que el plan, valuadas al ticket objetivo. */
  efectoCantidad: number;
  /** Lo que sumó o restó vender a un ticket distinto del objetivo, sobre las unidades realmente facturadas. */
  efectoPrecio: number;
}
export interface DesvioFacturacion {
  filas: DesvioFila[];
  real: number;
  objetivo: number;
  efectoCantidad: number;
  efectoPrecio: number;
  /** Ticket real ÷ ticket objetivo del conjunto, y unidades reales ÷ unidades del plan (por categoría, ponderado al ticket objetivo). */
  precioVsObjetivo: number | null;
  cantidadVsPlan: number | null;
}

/**
 * Por qué la facturación $ quedó arriba o abajo del objetivo: se parte la diferencia de cada categoría en
 * cantidad (unidades facturadas vs. plan, al ticket objetivo) y precio (ticket real vs. objetivo, sobre las unidades facturadas).
 * Cantidad + precio = facturado − objetivo, exacto. Una categoría sin plan, sin objetivo o sin ventas queda afuera.
 * El plan y el objetivo se prorratean a los días hábiles transcurridos, igual que el % de cumplimiento.
 */
export function desvioFacturacion(
  data: {
    diasTranscurridos: number[];
    diasTotal: number[];
    real: Pick<FacturacionGerenciaResult['real'], 'categoriasAdm'>;
    objetivo: Pick<FacturacionGerenciaResult['objetivo'], 'planVenta' | 'sillonesPesos' | 'colchonesPesos' | 'blockPesos' | 'reventaPesos'>;
  },
  idxs: number[],
): DesvioFacturacion {
  const filas: DesvioFila[] = [];
  for (const clave of ['sillones', 'colchones', 'block', 'reventa'] as const) {
    const adm = data.real.categoriasAdm[clave];
    let unidades = 0;
    let planUnidades = 0;
    let real = 0;
    let objetivo = 0;
    let efectoCantidad = 0;
    let efectoPrecio = 0;
    for (const i of idxs) {
      const plan = data.objetivo.planVenta[clave][i] ?? 0;
      const objMes = data.objetivo[`${clave}Pesos`][i] ?? 0;
      const u = adm.unidades[i] ?? 0;
      const neto = adm.neto[i] ?? 0;
      if (!(plan > 0 && objMes > 0 && u > 0)) continue;
      const prorr = objetivoProrrateado(1, data.diasTranscurridos[i] ?? 0, data.diasTotal[i] ?? 0);
      const planProrr = plan * prorr;
      const objProrr = objMes * prorr;
      const ticketObj = objMes / plan;
      const ticketReal = neto / u;
      unidades += u;
      planUnidades += planProrr;
      real += neto;
      objetivo += objProrr;
      efectoCantidad += (u - planProrr) * ticketObj;
      efectoPrecio += u * (ticketReal - ticketObj);
    }
    if (unidades > 0) filas.push({ clave, unidades, planUnidades, ticketReal: real / unidades, ticketObjetivo: planUnidades > 0 ? objetivo / planUnidades : 0, real, objetivo, efectoCantidad, efectoPrecio });
  }
  const real = filas.reduce((s, f) => s + f.real, 0);
  const objetivo = filas.reduce((s, f) => s + f.objetivo, 0);
  const efectoCantidad = filas.reduce((s, f) => s + f.efectoCantidad, 0);
  const efectoPrecio = filas.reduce((s, f) => s + f.efectoPrecio, 0);
  // Unidades al ticket objetivo (las reales vs. las del plan) y el real vs. el mismo conjunto al ticket objetivo.
  const unidadesAlObjetivo = filas.reduce((s, f) => s + f.unidades * f.ticketObjetivo, 0);
  return { filas, real, objetivo, efectoCantidad, efectoPrecio, precioVsObjetivo: razon(real, unidadesAlObjetivo), cantidadVsPlan: razon(unidadesAlObjetivo, objetivo) };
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
