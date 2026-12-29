/**
 * Pantallas que abren al instante con datos guardados mientras actualizan (servidor: gerencia-cache.ts y caché del Tablero central;
 * navegador: las rutas /api/logistica-* de useApiQuery). Se marcan con un punto al lado del número de versión (BaseLayout).
 * Al agregar o sacar caché de una pantalla, actualizar esta lista.
 */
const PAGINAS_CON_GUARDADO = new Set([
  '/tablero-central/indicadores',
  '/gerencia-general/ventas',
  '/gerencia-general/produccion',
  '/gerencia-general/facturacion',
  '/gerencia-general/facturacion-pesos',
  '/gerencia-general/estado-resultados',
  '/finanzas/costos-financieros',
  '/finanzas/liquidez',
  '/comercial/stock-sin-pedido',
  '/logistica/entregas',
  '/manufactura/productividad',
  '/manufactura/entrega-produccion',
  '/planta/ajustes-inventario',
  '/logistica/avance-carga',
  '/logistica/planificador-cargas',
  '/logistica/cumplimiento',
  '/logistica/kanban',
  '/logistica/costos-logisticos',
  '/logistica/rotacion-stock',
]);

export const tieneGuardado = (ruta: string) => PAGINAS_CON_GUARDADO.has(ruta.replace(/\/$/, ''));
