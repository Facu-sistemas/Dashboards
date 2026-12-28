/**
 * Tiempo de entrega de pedido a remito (Logística > Cumplimiento de entrega). Lógica pura, sin Odoo.
 * Objetivo: 9 de cada 10 unidades dentro del plazo de su categoría. El plazo baja por trimestre durante 2027.
 */
export type FamiliaEntrega = 'sillones' | 'colchones' | 'reventa';
export const FAMILIAS_ENTREGA: [FamiliaEntrega, string][] = [['sillones', 'Sillones'], ['colchones', 'Colchones'], ['reventa', 'Reventa']];

/** % de unidades que tiene que salir dentro del plazo. */
export const META_EN_PLAZO = 90;

/** Plazo (días corridos) por trimestre de 2027. */
const PLAZOS_2027: Record<FamiliaEntrega, [number, number, number, number]> = {
  sillones: [30, 30, 30, 30],
  colchones: [15, 10, 7, 5],
  reventa: [15, 10, 7, 5],
};

/** `mes` 'YYYY-MM'. Antes de 2027 se mide contra el primer escalón (línea de base); desde 2028 queda el plazo final. */
export function plazoDias(familia: FamiliaEntrega, mes: string): number {
  const year = Number(mes.slice(0, 4));
  const q = year < 2027 ? 0 : year > 2027 ? 3 : Math.floor((Number(mes.slice(5, 7)) - 1) / 3);
  return PLAZOS_2027[familia][q]!;
}

export interface FilaEntrega {
  id: number;
  nombre: string;
  familia: FamiliaEntrega;
  sub: string;
  kanban: boolean;
  /** días de pedido a remito → unidades. */
  hist: Record<string, number>;
}
export interface MesEntrega {
  mes: string;
  filas: FilaEntrega[];
}

export interface Acumulado {
  u: number;
  sumaDias: number;
  enPlazo: number;
  hist: Map<number, number>;
}

/** Junta las filas de los meses que pasan el filtro; cada unidad se compara con el plazo de SU mes de despacho. */
export function acumular(meses: MesEntrega[], filtro: (f: FilaEntrega) => boolean = () => true): Acumulado {
  const a: Acumulado = { u: 0, sumaDias: 0, enPlazo: 0, hist: new Map() };
  for (const m of meses) {
    for (const f of m.filas) {
      if (!filtro(f)) continue;
      const plazo = plazoDias(f.familia, m.mes);
      for (const [k, q] of Object.entries(f.hist)) {
        const dias = Number(k);
        a.u += q;
        a.sumaDias += dias * q;
        if (dias <= plazo) a.enPlazo += q;
        a.hist.set(dias, (a.hist.get(dias) ?? 0) + q);
      }
    }
  }
  return a;
}

export const promedioDias = (a: Acumulado): number | null => (a.u > 0 ? a.sumaDias / a.u : null);
export const pctEnPlazo = (a: Acumulado): number | null => (a.u > 0 ? (a.enPlazo / a.u) * 100 : null);

/** Cumplimiento contra la meta: 100 o más verde, 90 a 99,99 amarillo, menos de 90 rojo. */
export function semaforoEntrega(pct: number | null): 'verde' | 'amarillo' | 'rojo' | 'sin-dato' {
  if (pct === null) return 'sin-dato';
  const c = (pct / META_EN_PLAZO) * 100;
  return c >= 100 ? 'verde' : c >= 90 ? 'amarillo' : 'rojo';
}

/** Días en los que sale la proporción `p` (0-1) de las unidades. */
export function percentil(a: Acumulado, p: number): number | null {
  let ac = 0;
  for (const d of [...a.hist.keys()].sort((x, y) => x - y)) {
    ac += a.hist.get(d)!;
    if (ac >= a.u * p - 1e-9) return d;
  }
  return null;
}

export const RANGOS: [string, number, number][] = [['0–5', 0, 5], ['6–10', 6, 10], ['11–15', 11, 15], ['16–30', 16, 30], ['31–60', 31, 60], ['+60', 61, Infinity]];

/** % de unidades en cada rango de días. */
export function distribucion(a: Acumulado): number[] {
  return RANGOS.map(([, lo, hi]) => (a.u > 0 ? ([...a.hist].reduce((s, [d, q]) => (d >= lo && d <= hi ? s + q : s), 0) / a.u) * 100 : 0));
}
