// Presupuesto de compras (pedido de Compras, 30/12/2026):
//   unidades[mes] = compra nueva: consumo proyectado del mes + stock de seguridad al cierre − stock al cierre del mes anterior − OC que llegan ese mes,
//                   llevado al lote de compra (múltiplo, para arriba) y al mínimo por compra del proveedor.
//                   La seguridad se sumó a pedido de Compras el 31/12/2026 (antes era sin seguridad): semanas de seguridad × consumo semanal del mes siguiente,
//                   la misma que usa «Compra al llegar».
//                   (El motor le suma las OC ya emitidas: el presupuesto es todo lo que llega.)
//   pesos         = esas unidades × costo del producto, en el mes en que se pagan según la condición del proveedor
//                   (% al emitir la OC = lead time antes de la llegada; el resto a los días de pago desde la llegada; negativo = antes de llegar).
// Función pura: la usa el motor (plan-compras-motor.ts).

export interface EntradaPresupuestoU {
  /** Stock de hoy. */
  stock: number;
  /** OC ya emitidas que llegan en cada mes (las que faltan = 0). */
  ocLlegan: number[];
  /** Consumo proyectado de cada mes. */
  consumo: number[];
  /** Stock de seguridad que tiene que quedar al cierre de cada mes (falta o 0 = sin seguridad). */
  seguridad?: number[];
  /** Lote de compra: se compra de a esta cantidad (0 = cantidad exacta). */
  multiplo: number;
  /** Mínimo por compra (0 = sin mínimo). */
  minimo: number;
  /** false si el insumo no se compra («Se compra: No»): el presupuesto queda en 0. */
  seCompra: boolean;
  /** Cuántos meses calcular. */
  meses: number;
}

export interface SalidaPresupuestoU {
  /** Unidades que tienen que llegar en cada mes. */
  unidades: number[];
  /** Stock al cierre de cada mes con ese presupuesto (stock anterior + OC + presupuesto − consumo). */
  cierre: number[];
}

const fin = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

export function presupuestoUnidades(e: EntradaPresupuestoU): SalidaPresupuestoU {
  const mu = Math.max(0, fin(e.multiplo));
  const mi = Math.max(0, fin(e.minimo));
  const unidades: number[] = [];
  const cierre: number[] = [];
  let prev = fin(e.stock);
  for (let k = 0; k < e.meses; k++) {
    const oc = fin(e.ocLlegan[k]);
    const cons = Math.max(0, fin(e.consumo[k]));
    const seg = Math.max(0, fin(e.seguridad?.[k]));
    // Lo que falta para cubrir el consumo del mes y dejar la seguridad al cierre, con lo que quedó del mes anterior y lo que ya viene en camino.
    const falta = cons + seg - (prev + oc);
    let u = 0;
    if (e.seCompra && falta > 1e-9) {
      u = mu > 0 ? Math.ceil(falta / mu - 1e-9) * mu : falta;
      u = Math.max(u, mi);
    }
    unidades.push(u);
    prev = prev + oc + u - cons;
    cierre.push(prev);
  }
  return { unidades, cierre };
}

export interface CondicionPagoPresupuesto {
  /** Precio por unidad (costo del producto), sin IVA. */
  precio: number;
  /** Meses entre la emisión de la OC y la llegada. */
  leadMeses: number;
  /** Meses desde la llegada hasta el pago del saldo (negativo = antes de llegar). */
  mesesPago: number;
  /** Parte que se paga al emitir la OC (0 a 1). */
  pctEmitir: number;
  /** 1 sin IVA, 1,21 con IVA. */
  factorIva: number;
  /** Parte de la compra que se cuenta (1 = todo; el % en más o en menos del proveedor). */
  fraccion: number;
  /** Meses con columna propia; después va una columna más, «Posterior», con lo que se paga más tarde. */
  mesesHorizonte: number;
}

/**
 * Pago ($) del presupuesto por mes: mesesHorizonte columnas + «Posterior».
 * Lo que ya tendría que haberse pagado (emisión o saldo antes del mes en curso) cae en el mes en curso, como en el pago del plan.
 * Solo cuenta las compras de los meses del horizonte.
 */
export function pagoPresupuesto(unidades: number[], c: CondicionPagoPresupuesto): number[] {
  const n = c.mesesHorizonte;
  const pago = Array.from({ length: n + 1 }, () => 0);
  const pe = Math.min(1, Math.max(0, fin(c.pctEmitir)));
  const factor = fin(c.precio) * fin(c.factorIva) * fin(c.fraccion);
  const poner = (mes: number, v: number) => { const i = mes <= 0 ? 0 : mes >= n ? n : mes; pago[i] = (pago[i] ?? 0) + v; };
  for (let k = 0; k < Math.min(n, unidades.length); k++) {
    const base = fin(unidades[k]) * factor;
    if (base === 0) continue;
    poner(k - Math.round(c.leadMeses), pe * base);
    poner(k + Math.round(c.mesesPago), (1 - pe) * base);
  }
  return pago;
}
