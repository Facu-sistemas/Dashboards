/** Sumas ponderadas por unidades de la demora (LOG-05): alcanzan para armar promedio, desvío, mínimo, máximo y cobertura de cualquier filtro o período sin volver a Odoo. */

export const OBJETIVO_DEMORA_DIAS = 6;

export interface GrupoDemora {
  /** Unidades vinculadas (con demora medible). */
  n: number;
  /** Σ días × unidades. */
  s: number;
  /** Σ días² × unidades. */
  s2: number;
  min: number;
  max: number;
  /** Unidades vinculadas despachadas dentro del objetivo (≤ 6 días). */
  ok: number;
  /** Unidades despachadas en total (vinculadas o no). */
  d: number;
}

export const grupoVacio = (): GrupoDemora => ({ n: 0, s: 0, s2: 0, min: 0, max: 0, ok: 0, d: 0 });

export function agregarAlGrupo(g: GrupoDemora, dias: number, cantidad: number): void {
  g.min = g.n === 0 ? dias : Math.min(g.min, dias);
  g.max = g.n === 0 ? dias : Math.max(g.max, dias);
  g.n += cantidad;
  g.s += dias * cantidad;
  g.s2 += dias * dias * cantidad;
  if (dias <= OBJETIVO_DEMORA_DIAS) g.ok += cantidad;
}

export function sumarGrupos(grupos: GrupoDemora[]): GrupoDemora {
  const out = grupoVacio();
  for (const g of grupos) {
    out.d += g.d;
    if (g.n <= 0) continue;
    out.min = out.n === 0 ? g.min : Math.min(out.min, g.min);
    out.max = out.n === 0 ? g.max : Math.max(out.max, g.max);
    out.n += g.n;
    out.s += g.s;
    out.s2 += g.s2;
    out.ok += g.ok;
  }
  return out;
}

export interface EstadisticaDemora {
  unidadesVinculadas: number;
  unidadesDespachadas: number;
  promedio: number | null;
  desvio: number | null;
  minimo: number | null;
  maximo: number | null;
  /** % de unidades despachadas que se pudieron vincular con una fabricación. */
  cobertura: number | null;
  /** % de unidades vinculadas despachadas dentro del objetivo. */
  dentroObjetivo: number | null;
}

export function estadisticas(g: GrupoDemora): EstadisticaDemora {
  const promedio = g.n > 0 ? g.s / g.n : null;
  return {
    unidadesVinculadas: g.n,
    unidadesDespachadas: g.d,
    promedio,
    desvio: promedio === null ? null : Math.sqrt(Math.max(0, g.s2 / g.n - promedio * promedio)),
    minimo: g.n > 0 ? g.min : null,
    maximo: g.n > 0 ? g.max : null,
    cobertura: g.d > 0 ? Math.min(100, (g.n / g.d) * 100) : null,
    dentroObjetivo: g.n > 0 ? (g.ok / g.n) * 100 : null,
  };
}
