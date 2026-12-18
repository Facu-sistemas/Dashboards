/**
 * Medidas de block por tipo, con los kg por unidad de la pestaña "KILO BLOCK ODOO" de la planilla de stock de blocks
 * (columna "kilo block odoo 07/08/2025"). Odoo maneja los blocks en kg por tipo sin medida, así que esta tabla es lo que
 * permite pasar de unidades por medida a kg y cruzar contra Odoo. Si cambia un peso o aparece una medida nueva, se edita acá.
 *
 * `odoo` es el nombre del producto de la categoría "PI / Block Espuma" sin el prefijo "POLIESTER " (null = no existe en Odoo).
 */
export interface BloqueMedida {
  tipo: string;
  medida: string;
  kgUnidad: number;
  odoo: string | null;
}

function t(tipo: string, odoo: string | null, medidas: [string, number][]): BloqueMedida[] {
  return medidas.map(([medida, kgUnidad]) => ({ tipo, medida, kgUnidad, odoo }));
}

export const BLOQUES_CATALOGO: BloqueMedida[] = [
  ...t('15 VERDE OSCURO', 'VERDE OSCURO', [['188 x 276', 92.89], ['188 x 312', 105.0]]),
  ...t('15 AMARILLO', 'AMARILLO', [['188 x 276', 90.01]]),
  ...t('18 GRIS CLARO', 'GRIS CLARO', [['188 x 276', 115.24], ['188 x 312', 130.26], ['198 x 316', 138.95], ['198 x 356', 156.55]]),
  ...t('20 BLANCO (V)', 'BLANCO (V)', [['188 x 276', 126.44], ['188 x 296', 135.61], ['188 x 312', 142.93], ['198 x 316', 152.46], ['198 x 356', 171.77]]),
  ...t('20 NARANJA', 'NARANJA', [['188 x 276', 120.02]]),
  ...t('26 GRIS OSCURO', 'GRIS OSCURO', [['188 x 276', 156.02]]),
  ...t('26 ROSADO', 'ROSADO', [['188 x 276', 156.02]]),
  ...t('26 SOFT - AZUL HIPER', 'AZUL - HIPER', [['188 x 276', 156.02], ['188 x 296', 167.25], ['198 x 312', 176.3], ['198 x 316', 188.16], ['198 x 356', 211.88]]),
  ...t('24 CELESTE', 'CELESTE (L)', [['188 x 276', 152.53], ['198 x 276', 160.62], ['188 x 296', 163.59], ['188 x 312', 172.42], ['198 x 316', 183.92], ['198 x 356', 207.22]]),
  ...t('28 VERDE (B)', 'VERDE (B)', [['188 x 276', 176.49], ['198 x 276', 185.85], ['188 x 296', 189.29], ['188 x 312', 199.51], ['198 x 316', 212.81], ['198 x 356', 239.76]]),
  ...t('31 LILA (C)', 'LILA (C)', [['188 x 276', 188.71], ['198 x 276', 198.75], ['188 x 312', 213.32], ['198 x 316', 227.55], ['198 x 356', 256.37]]),
  ...t('CILINDRO (BLANCO)', 'CILINDRO BLANCO 20', [['1,80 diam.', 92.15]]),
  ...t('CILINDRO (Celeste)', 'CILINDRO CELESTE 16V', [['1,80 diam.', 75.47]]),
  ...t('Cilindro ALTO 1,50', null, [['1,80 diam.', 67.43]]),
];

export function bloqueKey(tipo: string, medida: string): string {
  return `${tipo}|${medida}`;
}

/**
 * Stock ideal (kanban) por tipo y medida, de la pestaña "kamban" de la planilla de planificación (columna "STOCK ideal").
 * Es lo que la planta quiere tener en el depósito: si el stock queda por debajo, la diferencia se agrega al plan del espumador.
 * Para cambiarlo se edita acá (los que no figuran valen 0).
 */
const IDEAL: [string, string, number][] = [
  ['15 VERDE OSCURO', '188 x 276', 5],
  ['15 VERDE OSCURO', '188 x 312', 4],
  ['15 AMARILLO', '188 x 276', 3],
  ['18 GRIS CLARO', '188 x 276', 6],
  ['18 GRIS CLARO', '188 x 312', 2],
  ['20 BLANCO (V)', '188 x 276', 18],
  ['20 BLANCO (V)', '188 x 312', 2],
  ['20 NARANJA', '188 x 276', 1],
  ['26 GRIS OSCURO', '188 x 276', 2],
  ['26 ROSADO', '188 x 276', 8],
  ['26 SOFT - AZUL HIPER', '188 x 276', 4],
  ['24 CELESTE', '188 x 276', 51],
  ['24 CELESTE', '188 x 312', 6],
  ['24 CELESTE', '198 x 316', 2],
  ['24 CELESTE', '198 x 356', 5],
  ['28 VERDE (B)', '188 x 276', 12],
  ['28 VERDE (B)', '198 x 316', 1],
  ['28 VERDE (B)', '198 x 356', 4],
  ['31 LILA (C)', '188 x 276', 6],
  ['31 LILA (C)', '198 x 316', 1],
  ['31 LILA (C)', '198 x 356', 5],
  ['CILINDRO (BLANCO)', '1,80 diam.', 32],
  ['CILINDRO (Celeste)', '1,80 diam.', 6],
  ['Cilindro ALTO 1,50', '1,80 diam.', 1],
];

export const STOCK_IDEAL: Record<string, number> = Object.fromEntries(IDEAL.map(([tipo, medida, n]) => [bloqueKey(tipo, medida), n]));

export function stockIdeal(tipo: string, medida: string): number {
  return STOCK_IDEAL[bloqueKey(tipo, medida)] ?? 0;
}
