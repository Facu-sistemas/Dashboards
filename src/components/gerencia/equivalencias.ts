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

/**
 * Nota al pie de Ventas y Facturación. Desde 12/2026 el total equivalente de estas dos pestañas se calcula por monto (ver
 * lib/equivalente-por-monto.ts): ya no usa los factores EQ_COL / EQ_BLO, que siguen vigentes en el Tablero central.
 */
export const NOTA_EQUIVALENCIA = 'Total equivalente = Σ por categoría (ingreso $ ÷ ticket objetivo de un sillón), con sillones, colchones y block, más reventa desde 2027. El ticket objetivo de sillón es fijo: consensuado $ ÷ unidades del plan de la planilla de Odoo.';
