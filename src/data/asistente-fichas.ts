/**
 * Fichas del asistente: "de dónde sale cada dato" por tab. Es la ÚNICA fuente que lee el asistente
 * (busca acá por palabras clave y, si hace falta, le pasa al modelo solo las 1–2 fichas más parecidas).
 *
 * - `area`/`tab`: slugs de areas.config.ts (la URL es /{area}/{tab}). Los tabs sin ficha se generan solos como "pendiente".
 * - `claves`: palabras con las que la gente nombra el dato (sin tildes da igual, se normaliza).
 * - Escribir solo lo verificado en el código: un origen equivocado es peor que ninguno.
 * Al tocar un tab, actualizar su ficha acá.
 */
export interface Ficha {
  area: string;
  tab: string;
  /** Respuesta de chat: 2-3 frases como entre compañeros (qué es, de dónde sale, cómo se calcula), técnica pero concisa. Si falta, se arma recortada. */
  corto?: string;
  /** Qué se ve en la pantalla, en una línea. */
  resumen: string;
  /** De dónde salen los datos (modelos de Odoo / tablas de Supabase / archivo). */
  fuente: string;
  /** Qué entra y qué no (filtros, estados, fechas). */
  criterio?: string;
  /** Cómo se calcula lo principal. */
  calculo?: string;
  /** Aclaraciones que evitan malas lecturas. */
  ojo?: string;
  claves: string[];
}

export const FICHAS: Ficha[] = [
  {
    area: 'manufactura',
    tab: 'plan-produccion',
    corto:
      'Es lo planificado contra lo que realmente se cerró, en unidades (UE en Living, cantidad en Colchones). Sale de las órdenes de fabricación de Odoo: planificado por fecha planificada, cerrado por fecha de fin. El cumplimiento cuenta solo lo que se cerró el mismo día que estaba planificado, dividido lo planificado hasta hoy.',
    resumen: 'Planificado, cumplimiento y cerrado de Colchones y Living, por día, semana, mes o año, contra el objetivo consensuado.',
    fuente:
      'Odoo, solo lectura: órdenes de fabricación (mrp.production) de la empresa Frontera, por categoría de producto (Colchones / Living). El objetivo sale de la tabla "Equipo de gestión" de Gerencia General (producción consensuada).',
    criterio:
      'Planificado: órdenes con fecha planificada (planning_date) dentro del período. Cerrado: órdenes terminadas (state=done) con fecha de fin (date_finished) dentro del período, aunque se hayan planificado antes.',
    calculo:
      'Unidades: Living usa "Unidades equivalentes" (x_studio_unidades_eq), Colchones la cantidad (product_qty). Producido = lo planificado que además se cerró el MISMO día en que estaba planificado. Cumplimiento % = producido ÷ planificado hasta hoy. Planificado % = planificado ÷ objetivo. Cerrado % = cerrado ÷ objetivo. El objetivo mensual se reparte en partes iguales entre los días hábiles del mes (fines de semana y feriados valen 0).',
    ojo: 'Una orden planificada hoy y cerrada mañana no cuenta para el cumplimiento de hoy, pero sí suma en "cerrado" de mañana.',
    claves: ['planificado', 'planificada', 'planificacion', 'cumplimiento', 'cerrado', 'cerrada', 'producido', 'objetivo', 'consensuado', 'unidades equivalentes', 'ue', 'orden de fabricacion', 'mo', 'colchones', 'living', 'sillones'],
  },
  {
    area: 'compras',
    tab: 'cumplimiento-proveedores',
    corto:
      'Mide si el proveedor entregó lo prometido y en fecha. Cruzo cada línea de OC confirmada de Odoo con su remito de entrada (WH/IN): fecha prevista contra el día que se validó el remito, y las devoluciones se restan. Ojo: si el proveedor no carga fecha, la prometida queda igual al día del pedido y el % a tiempo se infla.',
    resumen: 'Qué porcentaje de lo que prometió cada proveedor llegó a tiempo y completo, y OC contra remitos.',
    fuente:
      'Odoo, solo lectura. Líneas de OC confirmadas (purchase.order.line, OC en estado purchase/done) cruzadas con los movimientos de los remitos de entrada WH/IN (stock.move vinculado por purchase_line_id).',
    criterio:
      'Solo líneas con recepción por movimientos de stock (sin servicios de recepción manual) y con fecha prometida hasta hoy.',
    calculo:
      'Fecha prometida = "Fecha prevista" de la línea (date_planned). Fecha de recepción = día en que se validó el remito. Las devoluciones al proveedor se restan: neto = "Recibido" de la OC en Odoo.',
    ojo: 'Si el proveedor no carga fecha, la prometida queda igual al día del pedido y el % a tiempo se infla.',
    claves: ['cumplimiento', 'proveedor', 'proveedores', 'a tiempo', 'entrega', 'oc', 'orden de compra', 'remito', 'remitos', 'recepcion', 'prometida'],
  },
  {
    area: 'comercial',
    tab: 'salud-cartera',
    corto:
      'Clasifica a cada cliente por los días desde su última compra: activo, dormido o perdido. Sale de pedidos confirmados de Odoo (o facturas, si lo cambiás) y se recalcula con los umbrales que muevas. Para que dé igual que Clientes Activos, usá la misma fuente en los dos.',
    resumen: 'Estado de los clientes según su última compra (activo, dormido, perdido), Pareto e ISC.',
    fuente:
      'Odoo, solo lectura. Por defecto pedidos confirmados (sale.order en estado sale, por date_order); alternativa facturas publicadas (account.move out_invoice, por invoice_date). Las metas vienen de Odoo.',
    criterio:
      'Se carga a nivel día/cliente/vendedor/empresa y se recalcula en el navegador al mover período activo, monto mínimo, umbral de dormido, fecha de corte y empresa.',
    calculo: 'Días desde la última compra contra los umbrales elegidos; el estado y el Pareto salen de esa foto.',
    ojo: 'Clientes Activos usa la misma fuente: para que den el mismo número hay que elegir la misma fuente (pedidos o facturas) en ambos.',
    claves: ['cartera', 'salud', 'cliente', 'clientes', 'dormido', 'activo', 'perdido', 'pareto', 'isc', 'ultima compra'],
  },
  {
    area: 'gestion-calidad',
    tab: 'cinco-s',
    corto:
      'Son auditorías 5S que se cargan a mano en la pestaña (Supabase, no Odoo), con puntaje de 1 a 5 por criterio. Los dos primeros de Selección valen doble y la interior queda Reprobada si los dos críticos puntúan 1. Solo Laura y el dev cargan.',
    resumen: 'Auditorías 5S interior y exterior, puntaje por criterio y seguimiento calculado.',
    fuente: 'Supabase (no Odoo): las auditorías se cargan a mano en la propia tab y se guardan vía /api/calidad-5s.',
    criterio: 'Solo ven la tab quienes tienen el área Gestión de Calidad; solo Laura y el dev pueden cargar o borrar auditorías.',
    calculo:
      'Puntaje por criterio de 1 a 5 (o N/A). Los dos primeros criterios de Selección ponderan doble (Selección pasa de 40 a 50 puntos). La auditoría interior se marca Reprobada si los dos criterios críticos puntúan 1.',
    claves: ['5s', 'cinco s', 'auditoria', 'auditorias', 'orden y limpieza', 'seleccion', 'reprobada', 'laura'],
  },
  {
    area: 'almacen',
    tab: 'mapa-deposito',
    corto:
      'Es el mapa del depósito en dos pasos: bloques y, adentro, la grilla de cada rack. Ubicaciones y stock vienen de Odoo; el dibujo del layout se guarda aparte.',
    resumen: 'Mapa del depósito en dos pasos: vista de bloques y detalle de la grilla de cada rack.',
    fuente: 'Odoo (ubicaciones y stock del depósito, solo lectura); el dibujo del layout se guarda aparte vía /api/almacen-layout.',
    claves: ['mapa', 'deposito', 'rack', 'ubicacion', 'ubicaciones', 'almacen 2', 'estanteria', 'posicion'],
  },
];
