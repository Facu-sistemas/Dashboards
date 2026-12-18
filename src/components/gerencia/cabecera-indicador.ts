import type { Indicador } from '@/lib/tablero-central/catalogo';

/**
 * Cabecera estándar (la del Tablero central) para pestañas de detalle de un indicador del catálogo.
 * CabeceraPeriodo mide "% de cumplimiento"; acá se arma ese % para indicadores que no son "real / objetivo":
 *  - Más es mejor ('+'): valor / objetivo × 100.
 *  - Menos es mejor ('-'): objetivo / valor × 100 (si el objetivo es 0, cumplir es estar en 0).
 */
export function pctCumplimientoIndicador(ind: Pick<Indicador, 'direccion'>, valor: number | null, objetivo: number): number | null {
  if (valor === null || !Number.isFinite(valor)) return null;
  if (ind.direccion === '+') return objetivo > 0 ? (valor / objetivo) * 100 : null;
  if (valor <= objetivo) return 100;
  return objetivo > 0 ? (objetivo / valor) * 100 : 0;
}

export interface MesIndicador {
  /** Valor del indicador en el mes; null = sin dato o mes que no empezó. */
  valor: number | null;
  enCurso: boolean;
}

const promedio = (v: (number | null)[]) => {
  const x = v.filter((n): n is number => n !== null);
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
};

/** Props `meses` y `acumulado` de CabeceraPeriodo a partir del valor mensual del indicador (el acumulado es el promedio de los meses con dato). */
export function resumenCabeceraIndicador(ind: Pick<Indicador, 'direccion'>, objetivo: number, serie: MesIndicador[], nMeses: number, idxs: number[]) {
  const hasta = idxs.length > 0 ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  const valores = Array.from({ length: 12 }, (_, i) => (i < nMeses ? (serie[i]?.valor ?? null) : null));
  const pct = (lista: (number | null)[]) => pctCumplimientoIndicador(ind, promedio(lista), objetivo);
  return {
    meses: Array.from({ length: 12 }, (_, i) => ({ pct: pctCumplimientoIndicador(ind, valores[i] ?? null, objetivo), enCurso: !!serie[i]?.enCurso })),
    acumulado: {
      hasta,
      pct: pct(valores.slice(0, hasta + 1)),
      detalle: [1, 2, 3, 4].map((q) => ({ label: `Q${q}`, pct: (q - 1) * 3 <= hasta ? pct(valores.slice((q - 1) * 3, Math.min(q * 3, hasta + 1))) : null })),
    },
  };
}
