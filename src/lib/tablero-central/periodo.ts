import type { Indicador } from './catalogo';

/** Período del tablero: el mes elegido, el trimestre calendario hasta ese mes, o el año hasta ese mes. */
export type Periodo = 'mes' | 'trimestre' | 'acumulado';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Meses ('YYYY-MM') que entran en el período, terminando en `mes`. Trimestre: desde el 1° mes de su trimestre. Acumulado: desde enero. */
export function mesesDelPeriodo(periodo: Periodo, mes: string): string[] {
  const y = mes.slice(0, 4);
  const m = Number(mes.slice(5, 7));
  const desde = periodo === 'mes' ? m : periodo === 'trimestre' ? Math.floor((m - 1) / 3) * 3 + 1 : 1;
  return Array.from({ length: m - desde + 1 }, (_, i) => `${y}-${String(desde + i).padStart(2, '0')}`);
}

/** "T4 2026 (oct–dic)" / "Acumulado 2026 (ene–nov)"; el mes solo lo escribe quien llama. */
export function etiquetaPeriodo(periodo: Periodo, mes: string): string | null {
  if (periodo === 'mes') return null;
  const ms = mesesDelPeriodo(periodo, mes);
  const rango = ms.length > 1 ? `${MESES[Number(ms[0]!.slice(5, 7)) - 1]}–${MESES[Number(mes.slice(5, 7)) - 1]}` : MESES[Number(mes.slice(5, 7)) - 1]!;
  return periodo === 'trimestre' ? `T${Math.floor((Number(mes.slice(5, 7)) - 1) / 3) + 1} ${mes.slice(0, 4)} (${rango})` : `Acumulado ${mes.slice(0, 4)} (${rango})`;
}

const SE_SUMA: Indicador['unidad'][] = ['$M', '$', 'kg', 'OC', 'u.'];

export interface ValorPeriodo {
  valor: number | null;
  objetivo: number;
  /** Cuántos meses del período tuvieron dato / cuántos tiene el período. */
  conDato: number;
  total: number;
  suma: boolean;
}

/**
 * Valor de un indicador en un período, armado desde su serie mensual (la de los 12 meses que terminan en el mes elegido):
 * porcentajes, días y puntos = promedio de los meses con dato; montos y kilos = suma (el objetivo también). Para un porcentaje es
 * una aproximación (promedio de los meses, no el cálculo sobre el total del período).
 */
export function valorDelPeriodo(ind: Pick<Indicador, 'unidad' | 'objetivo' | 'serieAcumulada'>, meses: string[], mesesSerie: string[], serie: (number | null)[] | undefined, objetivos: (number | null)[] | undefined): ValorPeriodo {
  // Serie ya acumulada: el valor del período es el del último mes, sin promediar.
  if (ind.serieAcumulada) {
    const k = mesesSerie.indexOf(meses[meses.length - 1]!);
    const v = k >= 0 ? (serie?.[k] ?? null) : null;
    return { valor: v, objetivo: (k >= 0 ? objetivos?.[k] : null) ?? ind.objetivo, conDato: v == null ? 0 : meses.length, total: meses.length, suma: false };
  }
  const suma = SE_SUMA.includes(ind.unidad);
  const pares: { v: number; o: number }[] = [];
  for (const m of meses) {
    const k = mesesSerie.indexOf(m);
    const v = k >= 0 ? serie?.[k] : null;
    if (v != null) pares.push({ v, o: objetivos?.[k] ?? ind.objetivo });
  }
  const total = meses.length;
  if (!pares.length) return { valor: null, objetivo: ind.objetivo, conDato: 0, total, suma };
  const acc = (f: (p: { v: number; o: number }) => number) => pares.reduce((a, p) => a + f(p), 0);
  const div = suma ? 1 : pares.length;
  return { valor: acc((p) => p.v) / div, objetivo: acc((p) => p.o) / div, conDato: pares.length, total, suma };
}
