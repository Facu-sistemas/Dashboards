/**
 * Con qué texto empieza el bloque de la pestaña de detalle donde está el dato de cada indicador: al hacer click en la tarjeta del
 * tablero, AreaLayout baja hasta ahí. Si en una pestaña se cambia el título, hay que cambiarlo acá (si no, solo deja de bajar).
 * Los que no figuran muestran el dato arriba de todo (o la pestaña no lo muestra).
 */
export const ANCLAS: Record<string, string> = {
  'costo-no-calidad-comercial': 'Semáforo contra objetivo',
  'costo-no-calidad-produccion': 'Semáforo contra objetivo',
  'costo-no-calidad-logistica': 'Semáforo contra objetivo',
  'indice-mix-constante': 'Índice a mix constante',
  'plan-venta': 'Total eq. sillones',
  'plan-consensuado': 'Total eq. sillones',
  'facturacion-objetivo': 'Total facturado $',
  'dif-inventario-pf-monto': 'Objetivo',
  'dif-inventario-mp': 'Objetivo',
  'prev-vs-correctivo': 'Preventivo vs correctivo',
  'costo-logistico': 'Costo logístico ·',
  'costo-m3': 'Índice ·',
  'stock-rotacion': 'No Kanban con pedido · valor',
  'stock-sin-pedido': 'Plata inmovilizada sin pedido',
  'demora-produccion-remito': 'LOG 05Demora logística de despacho',
  'participacion-kanban': 'Stock físico Kanban',
  'desvio-entrega': 'Cumplimiento por mes',
  'plazo-produccion': 'Cumplimiento de plazo de producción',
  'plazo-produccion-colchones': 'Cumplimiento de plazo de producción',
  'carga-m3': 'Resultado del período',
  'auditoria-5s-3s': 'Línea 3S',
  'auditoria-5s-4s': 'Línea 4S',
  'auditoria-5s-almacen': 'Almacén',
  'auditoria-5s-deposito': 'Depósito producto terminado',
  'clientes-activos-meta': 'Evolución de clientes activos',
  'productividad-mo': 'Productividad de planta',
  ausentismo: 'Ausentismo',
  'calif-proveedores': 'Entrega a tiempo',
  'inventario-inmovilizado': 'N1 · Capital inmovilizado',
  'costo-financiero': 'Optimización del costo financiero',
  'cumpl-planificacion': 'Living',
  'avance-sgc': 'SGC general',
  // Los tres abren Finanzas > Presupuestos con el área ya marcada: bajan al porcentaje usado.
  'presupuesto-comercial': 'del presupuesto usado',
  'presupuesto-produccion': 'del presupuesto usado',
  'presupuesto-rrhh': 'del presupuesto usado',
  'presupuesto-compras':'N2.1 · Presupuesto y cumplimiento',
};
