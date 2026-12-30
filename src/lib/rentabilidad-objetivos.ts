/** Objetivos de % de rentabilidad (en %) de un año. `mensual` y `acumulada` van de enero a diciembre; `trimestral`, de Q1 a Q4. */
export interface ObjetivosRentabilidad {
  mensual: (number | null)[];
  acumulada: (number | null)[];
  trimestral: (number | null)[];
}

/** Objetivo fijo que se usa si el año o el mes no están cargados en Odoo (el de la web de Anto: verde desde 10%, amarillo desde 5%). */
export const RENTABILIDAD_FIJA = 10;
/** Amarillo hasta la mitad del objetivo (con 10% da el 5% de siempre). */
export const TOLERANCIA_RENTABILIDAD = 0.5;

/** Objetivo del período que se mira: M0..M11 = Mensual, Q1..Q4 = Trimestral, ACU = Acumulada del último mes cerrado (`hasta`, 0 = enero). */
export function objetivoRentabilidad(o: ObjetivosRentabilidad | null | undefined, periodo: string, hasta = -1): { valor: number; deOdoo: boolean } {
  const v = periodo.startsWith('M') ? o?.mensual[Number(periodo.slice(1))] : periodo.startsWith('Q') ? o?.trimestral[Number(periodo.slice(1)) - 1] : o?.acumulada[hasta];
  return v == null ? { valor: RENTABILIDAD_FIJA, deOdoo: false } : { valor: v, deOdoo: true };
}

/** Desde qué % es amarillo. Con un objetivo negativo (diciembre) el margen se resta igual. */
export const pisoAmarillo = (objetivo: number) => objetivo - Math.abs(objetivo) * TOLERANCIA_RENTABILIDAD;

export function estadoRentabilidad(pct: number | null | undefined, objetivo: number): 'verde' | 'amarillo' | 'rojo' | null {
  if (pct == null) return null;
  return pct >= objetivo ? 'verde' : pct >= pisoAmarillo(objetivo) ? 'amarillo' : 'rojo';
}
