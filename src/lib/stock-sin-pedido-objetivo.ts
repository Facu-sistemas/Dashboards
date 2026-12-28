/**
 * Objetivo de Stock sin pedido: bajar en línea recta durante 2027 desde el cierre de 2026 hasta $0 en diciembre.
 * La base queda fija acá: si se calculara en vivo cambiaría con los pedidos pendientes de cada día.
 */
export const BASE_SIN_PEDIDO = 213_600_000; // valor al 24/12/2026: reemplazar por el cierre del 31/12
export const ANIO_OBJETIVO = 2027;

/** Objetivo en pesos del mes 'YYYY-MM'. Antes de 2027 es la línea base. */
export function objetivoSinPedido(mes: string): number {
  const anio = Number(mes.slice(0, 4));
  if (anio < ANIO_OBJETIVO) return BASE_SIN_PEDIDO;
  if (anio > ANIO_OBJETIVO) return 0;
  return Math.round((BASE_SIN_PEDIDO * (12 - Number(mes.slice(5, 7)))) / 12);
}
