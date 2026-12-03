import type { Resolver } from './tipos';

/**
 * Registro de resolvers por clave (la del campo `resolver` del catálogo). Se van sumando a medida que se conecta
 * cada indicador; los que no están acá se muestran como "Sin dato". Cada archivo es solo lectura.
 */
export const RESOLVERS: Record<string, Resolver> = {};
