/**
 * Factores del «total equivalente en sillones» de Gerencia General. Son los
 * mismos para todos los años (2026, 2027…); si cambian, se cambian acá y
 * se actualizan solos las cuentas, las notas y los hover de las tres pestañas.
 */

/** Ventas y Facturación: 1 sillón = 3 colchones. */
export const EQ_COL = 3;
/** Ventas y Facturación: 1 sillón = 55 kg de block de goma espuma (antes 60; cambio pedido por Gerencia el 2/12/2026). */
export const EQ_BLO = 55;
/** Producción: relación que surge de la fila «Consensuado equivalente Unidades» de la planilla de objetivos. */
export const EQ_COL_PROD = 10;

/** Nota al pie de Ventas y Facturación (también se usa en los hover). */
export const NOTA_EQUIVALENCIA = `Total equivalente = sillones + colchones ÷ ${EQ_COL} + block ÷ ${EQ_BLO} kg (1 sillón = ${EQ_COL} colchones = ${EQ_BLO} kg de block; mismo factor para todos los años).`;
