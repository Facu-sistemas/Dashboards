// Mínimo y máximo que se proponen para la regla de reabastecimiento de Odoo (Compras › Mín/máx a Odoo). Función pura.
// - El lote mínimo de compra sube el máximo a mínimo + lote: así, cuando el stock baja del mínimo, Odoo pide al menos el lote.
//   (La regla de Odoo no tiene «lote mínimo»: solo mínimo, máximo y múltiplo.)
// - Los dos se redondean para arriba: al múltiplo si lo hay; si no, al entero cuando el insumo se cuenta (unidades, pares…).
//   Metros, kilos y litros quedan con decimales.

/** Unidades de medida de Odoo que se cuentan de a una (no se compran fracciones). */
const DISCRETAS = /^(u|un|und|unidad|unidades|unidad de mil|par|pares|docena|docenas|caja|cajas|rollo|rollos|bolsa|bolsas|paquete|paquetes|pieza|piezas)$/i;

export function esUnidadDiscreta(unidad: string): boolean {
  return DISCRETAS.test(unidad.trim());
}

/** Redondea para arriba a `paso` (0 = sin redondeo). Tolera errores de coma flotante (75,0000001 → 75). */
export function redondearArriba(x: number, paso: number): number {
  if (!(paso > 0) || !Number.isFinite(x)) return x;
  return Math.ceil(x / paso - 1e-9) * paso;
}

export interface EntradaMinMax {
  minCalc: number;
  maxCalc: number;
  minFijo: number | null;
  maxFijo: number | null;
  /** Múltiplo de compra (0 = sin múltiplo). */
  multiplo: number;
  /** Mínimo por compra (0 = sin mínimo). */
  lote: number;
  unidad: string;
}

export interface MinMaxOdoo {
  minimo: number;
  maximo: number;
  /** A qué se redondeó: 'multiplo', 'entero' o null (sin redondeo). */
  redondeo: 'multiplo' | 'entero' | null;
  /** true si el lote mínimo subió el máximo. */
  porLote: boolean;
}

export function minMaxParaOdoo(e: EntradaMinMax): MinMaxOdoo {
  const minimo0 = e.minFijo ?? e.minCalc;
  let max0 = e.maxFijo ?? e.maxCalc;
  let porLote = false;
  // El máximo fijo cargado a mano manda: el lote solo sube el máximo calculado.
  if (e.lote > 0 && e.maxFijo == null && minimo0 + e.lote > max0) {
    max0 = minimo0 + e.lote;
    porLote = true;
  }
  const paso = e.multiplo > 0 ? e.multiplo : esUnidadDiscreta(e.unidad) ? 1 : 0;
  const redondeo: MinMaxOdoo['redondeo'] = e.multiplo > 0 ? 'multiplo' : paso > 0 ? 'entero' : null;
  const minimo = redondearArriba(minimo0, paso);
  const maximo = Math.max(minimo, redondearArriba(max0, paso));
  return { minimo, maximo, redondeo, porLote };
}
