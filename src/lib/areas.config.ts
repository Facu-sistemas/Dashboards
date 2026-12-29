/**
 * Central registry of every area on the Home grid and its tabs. Order here
 * is the order cards render in on Home and tabs render in on each area's
 * sub-navbar.
 *
 * Icons/colors are placeholders (pending definition of Frontera Living's
 * institutional palette/iconography) — swap `icon`/`accent` per area once
 * that's defined, nothing else needs to change.
 */

export interface TabConfig {
  slug: string;
  name: string;
  /** Pestaña restringida: solo la ven y abren quienes cumplan la regla (ver tab-acceso.ts). Sin esto, la ve todo el que tenga el área. */
  acceso?: 'admin-rrhh' | 'solicitudes' | 'registrar-caras' | 'planta-general' | 'editor-plan-compras';
  /** Subdivisión dentro del área: la barra de pestañas muestra una fila por grupo, con su nombre a la izquierda. */
  grupo?: string;
  /** Desplegable: las pestañas con el mismo `menu` se juntan en un solo botón de la barra que abre la lista. */
  menu?: string;
}

export type AccentColor = 'brand' | 'purple' | 'amber' | 'emerald' | 'orange' | 'teal' | 'cyan' | 'rose' | 'indigo';

export interface AreaConfig {
  slug: string;
  name: string;
  description: string;
  accent: AccentColor;
  /** Inner SVG markup (no outer <svg>), rendered inside a 24x24 viewBox by AreaCard. */
  icon: string;
  tabs: TabConfig[];
}

// Each key maps to complete Tailwind class names (not built from the
// AccentColor string at runtime) so the JIT compiler can find and generate
// them — a dynamic `bg-${accent}-500` template wouldn't be detected.
// `text` uses the `accent-*` tokens (theme-aware, see tailwind.config.mjs +
// global.css) — `bg`/`ring` stay on the standard Tailwind palette at low
// opacity, which reads fine unchanged in both themes.
export const ACCENT_CLASSES: Record<AccentColor, { bg: string; text: string; ring: string }> = {
  brand: { bg: 'bg-brand-500/10', text: 'text-brand-400', ring: 'group-hover:ring-brand-500/30' },
  purple: { bg: 'bg-purple-500/10', text: 'text-accent-purple', ring: 'group-hover:ring-purple-500/30' },
  amber: { bg: 'bg-amber-500/10', text: 'text-accent-amber', ring: 'group-hover:ring-amber-500/30' },
  emerald: { bg: 'bg-emerald-500/10', text: 'text-accent-emerald', ring: 'group-hover:ring-emerald-500/30' },
  orange: { bg: 'bg-orange-500/10', text: 'text-accent-orange', ring: 'group-hover:ring-orange-500/30' },
  teal: { bg: 'bg-teal-500/10', text: 'text-accent-teal', ring: 'group-hover:ring-teal-500/30' },
  cyan: { bg: 'bg-cyan-500/10', text: 'text-accent-cyan', ring: 'group-hover:ring-cyan-500/30' },
  rose: { bg: 'bg-rose-500/10', text: 'text-accent-rose', ring: 'group-hover:ring-rose-500/30' },
  indigo: { bg: 'bg-indigo-500/10', text: 'text-accent-indigo', ring: 'group-hover:ring-indigo-500/30' },
};

const ICONS = {
  barChart: '<rect x="4" y="12" width="3" height="8"/><rect x="10.5" y="8" width="3" height="12"/><rect x="17" y="4" width="3" height="16"/>',
  people:
    '<circle cx="8" cy="7" r="2.5"/><rect x="4" y="12" width="8" height="7" rx="2"/><circle cx="16.5" cy="8" r="2"/><rect x="13" y="13" width="7" height="6" rx="2"/>',
  building: '<polygon points="4,10 12,4 20,10"/><rect x="5" y="10" width="14" height="10"/><rect x="10" y="14" width="4" height="6"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><polyline points="8,12.5 11,15.5 16,9"/>',
  gear: '<polygon points="12,3 18,7 18,17 12,21 6,17 6,7"/><circle cx="12" cy="12" r="3"/>',
  trendUp: '<polyline points="4,17 10,11 14,15 20,7"/><polyline points="14,7 20,7 20,13"/>',
  box: '<polygon points="4,8 12,4 20,8 12,12"/><line x1="4" y1="8" x2="4" y2="17"/><line x1="20" y1="8" x2="20" y2="17"/><line x1="12" y1="12" x2="12" y2="21"/><polyline points="4,17 12,21 20,17"/>',
  cart: '<rect x="6" y="7" width="12" height="7" rx="1"/><line x1="3" y1="4" x2="6" y2="4"/><line x1="6" y1="4" x2="6" y2="7"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>',
  ruler: '<rect x="3" y="9" width="18" height="6" rx="1"/><line x1="7" y1="9" x2="7" y2="12"/><line x1="11" y1="9" x2="11" y2="15"/><line x1="15" y1="9" x2="15" y2="12"/><line x1="19" y1="9" x2="19" y2="15"/>',
  flask: '<path d="M9 3h6"/><path d="M10 3v6.5L4.6 18a2 2 0 001.7 3h11.4a2 2 0 001.7-3L14 9.5V3"/><path d="M7.5 15h9"/>',
  truck:
    '<rect x="2" y="7" width="11" height="9" rx="1"/><path d="M13 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="16.5" cy="18" r="1.8"/>',
  faceScan:
    '<path d="M4 8V6a2 2 0 012-2h2"/><path d="M16 4h2a2 2 0 012 2v2"/><path d="M20 16v2a2 2 0 01-2 2h-2"/><path d="M8 20H6a2 2 0 01-2-2v-2"/><circle cx="12" cy="10" r="2.5"/><path d="M7.5 17c.8-2 2.4-3 4.5-3s3.7 1 4.5 3"/>',
  factory:
    '<path d="M3 20V10l6 3v-3l6 3V6h3v14z"/><line x1="3" y1="20" x2="21" y2="20"/>',
  gauge: '<path d="M4 18a8 8 0 1116 0"/><line x1="12" y1="18" x2="16.5" y2="11"/><circle cx="12" cy="18" r="1.4"/><line x1="6.3" y1="12.3" x2="7.5" y2="13"/><line x1="12" y1="8" x2="12" y2="9.3"/><line x1="17.7" y1="12.3" x2="16.5" y2="13"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.66 3.13 3 7 3s7-1.34 7-3V6"/><path d="M5 12v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6"/>',
};

export const AREAS: AreaConfig[] = [
  {
    slug: 'tablero-central',
    name: 'Tablero central',
    description: 'Todos los indicadores de la empresa con semáforo, en una sola pantalla',
    accent: 'purple',
    icon: ICONS.gauge,
    tabs: [{ slug: 'indicadores', name: 'Indicadores' }],
  },
  {
    slug: 'compras',
    name: 'Compras',
    description: 'Facturación y consumo de materia prima',
    accent: 'brand',
    icon: ICONS.barChart,
    tabs: [
      { slug: 'resumen', name: 'Resumen' },
      { slug: 'inventario-inmovilizado', name: 'Inventario inmovilizado' },
      { slug: 'aviso-quiebre', name: 'Aviso de quiebre' },
      { slug: 'facturacion', name: 'Facturación' },
      { slug: 'cumplimiento-proveedores', name: 'Cumplimiento proveedores' },
      { slug: 'compras-urgentes', name: 'Compras urgentes' },
      { slug: 'plan-compras-mp', name: 'Plan de ventas y compras MP' },
      { slug: 'presupuesto-compras', name: 'Presupuesto de compras' },
      { slug: 'reabastecimiento-odoo', name: 'Mín/máx a Odoo', acceso: 'editor-plan-compras' },
    ],
  },
  {
    slug: 'rrhh',
    name: 'RRHH',
    description: 'Vacaciones y datos de empleados',
    accent: 'purple',
    icon: ICONS.people,
    tabs: [
      { slug: 'resumen', name: 'Resumen' },
      { slug: 'vacaciones', name: 'Vacaciones' },
      { slug: 'horas', name: 'Horas' },
      { slug: 'ausentismo', name: 'Ausentismo' },
      { slug: 'rotacion', name: 'Rotación' },
      { slug: 'horas-extras', name: 'Horas extras', acceso: 'admin-rrhh' },
      { slug: 'planilla', name: 'Planilla' },
      { slug: 'solicitudes', name: 'Solicitudes', acceso: 'solicitudes' },
      { slug: 'administracion', name: 'Administración', acceso: 'admin-rrhh' },
      { slug: 'postulaciones', name: 'Postulaciones', acceso: 'admin-rrhh' },
    ],
  },
  {
    slug: 'gerencia-general',
    name: 'Gerencia General',
    description: 'Ventas, producción y facturación real vs. objetivo',
    accent: 'amber',
    icon: ICONS.building,
    tabs: [
      { slug: 'ventas', name: 'Ventas' },
      { slug: 'produccion', name: 'Producción' },
      { slug: 'facturacion', name: 'Facturación' },
      { slug: 'facturacion-pesos', name: 'Facturación ($)' },
      { slug: 'estado-resultados', name: 'Estado de resultados' },
    ],
  },
  {
    slug: 'gestion-calidad',
    name: 'Gestión de Calidad',
    description: 'Tickets de soporte por tipo y prioridad',
    accent: 'emerald',
    icon: ICONS.checkCircle,
    tabs: [
      { slug: 'tickets-soporte', name: 'Tickets de Soporte' },
      { slug: 'reparaciones-colchones', name: 'Reparaciones' },
      { slug: 'costo-devoluciones', name: 'Costo de devoluciones' },
      { slug: 'quiz-bandas', name: 'Quiz de Bandas' },
      { slug: 'sgc-iso', name: 'SGC ISO 9001' },
      { slug: 'cinco-s', name: '5S' },
    ],
  },
  {
    slug: 'manufactura',
    name: 'Producción',
    description: 'Ventas, eficiencia y plan de producción',
    accent: 'orange',
    icon: ICONS.gear,
    tabs: [
      { slug: 'plan-produccion', name: 'Plan de Producción' },
      { slug: 'entrega-produccion', name: 'Entrega producción' },
      { slug: 'productividad', name: 'Productividad' },
      { slug: 'scrap', name: 'Scrap' },
      { slug: 'seguimiento-mo', name: 'Seguimiento MO' },
      { slug: 'lineas-dotacion', name: 'Líneas y dotación' },
      { slug: 'telas-cortadas', name: 'Telas cortadas' },
      { slug: 'mas-detalles', name: 'Más Detalles' },
    ],
  },
  {
    slug: 'finanzas',
    name: 'Finanzas',
    description: 'Objetivos financieros, crédito, cheques y pedidos pendientes por cliente',
    accent: 'emerald',
    icon: ICONS.coins,
    tabs: [
      { slug: 'costos-financieros', name: 'Costos financieros' },
      { slug: 'liquidez', name: 'Liquidez y cumplimiento' },
      { slug: 'presupuestos', name: 'Presupuestos' },
      { slug: 'riesgo-credito', name: 'Riesgo de crédito' },
      { slug: 'credito-cheques', name: 'Crédito y Cheques' },
      { slug: 'distribucion-cheques', name: 'Distribución de Cheques' },
    ],
  },
  {
    slug: 'almacen',
    name: 'Almacén',
    description: 'Mapa de ubicaciones de stock, etiquetas y control de recepción',
    accent: 'cyan',
    icon: ICONS.box,
    tabs: [
      { slug: 'mapa-deposito', name: 'Mapa de Depósito' },
      { slug: 'historial', name: 'Historial' },
      { slug: 'etiquetas-proveedor', name: 'Etiquetas de Proveedor' },
      { slug: 'gs1', name: 'GS1' },
      { slug: 'control-recepcion', name: 'Control de Recepción' },
    ],
  },
  {
    slug: 'produccion',
    name: 'Herramientas de producción',
    description: 'Calculadoras, optimizadores y planificación de colchones y living',
    accent: 'amber',
    icon: ICONS.ruler,
    tabs: [
      { slug: 'calculadora-bandas', name: 'Calculadora de Bandas', grupo: 'Colchón' },
      { slug: 'optimizador-multicorte', name: 'Optimizador Multicorte', grupo: 'Colchón' },
      { slug: 'planificado-linea', name: 'Planificado Línea', grupo: 'Colchón' },
      { slug: 'espumado', name: 'Espumado', grupo: 'Colchón' },
      { slug: 'telamax', name: 'Telamax', grupo: 'Living' },
      { slug: 'lineas-sillon', name: 'Líneas de Sillones', grupo: 'Living' },
      { slug: 'optimizador-vertical', name: 'Optimizador Vertical', grupo: 'Living' },
    ],
  },
  {
    slug: 'comercial',
    name: 'Comercial',
    description: 'Tendencia de precios y concentración de clientes',
    accent: 'rose',
    icon: ICONS.cart,
    tabs: [
      { slug: 'salud-cartera', name: 'Salud de la Cartera' },
      { slug: 'clientes-activos', name: 'Clientes Activos' },
      { slug: 'stock-sin-pedido', name: 'Stock sin pedido' },
      { slug: 'costos', name: 'Costos' },
      { slug: 'tendencia-precios', name: 'Tendencia de Precios' },
      { slug: 'detalle-produccion', name: 'Detalle de Producción' },
    ],
  },
  {
    slug: 'logistica',
    name: 'Logística',
    description: 'Envíos y despachos',
    accent: 'indigo',
    icon: ICONS.truck,
    tabs: [
      { slug: 'avance-carga', name: 'Avance de carga' },
      { slug: 'planificador-cargas', name: 'Planificador de cargas' },
      { slug: 'despachos', name: 'Pendientes de despacho' },
      { slug: 'cumplimiento', name: 'Cumplimiento de entrega' },
      { slug: 'kanban', name: 'Kanban' },
      { slug: 'entregas', name: 'Entregas' },
      { slug: 'costos-logisticos', name: 'Costos logísticos' },
      { slug: 'rotacion-stock', name: 'Composición del stock' },
    ],
  },
  {
    slug: 'fichaje',
    name: 'Fichaje',
    description: 'Entrada y salida con reconocimiento facial',
    accent: 'teal',
    icon: ICONS.faceScan,
    tabs: [
      { slug: 'reconocer', name: 'Reconocer' },
      { slug: 'registrar', name: 'Registrar', acceso: 'registrar-caras' },
      { slug: 'aviso', name: 'Aviso de privacidad' },
    ],
  },
  {
    slug: 'planta',
    name: 'Planta',
    description: 'Carpintería, embalaje, calidad CNC, ajustes de inventario y mantenimiento',
    accent: 'teal',
    icon: ICONS.factory,
    tabs: [
      { slug: 'calculadora-carpinteria', name: 'Calculadora Carpintería' },
      { slug: 'embalaje', name: 'Embalaje' },
      { slug: 'calidad-cnc', name: 'Calidad (CNC)', acceso: 'planta-general' },
      { slug: 'ajustes-inventario', name: 'Ajustes de inventario', acceso: 'planta-general' },
      { slug: 'mantenimiento', name: 'Mantenimiento', acceso: 'planta-general' },
    ],
  },
  {
    slug: 'test',
    name: 'Test',
    description: 'Experimentos y prototipos',
    accent: 'purple',
    icon: ICONS.flask,
    tabs: [
      { slug: 'utiles', name: 'Útiles' },
      { slug: 'cumpleanos', name: 'Cumpleaños' },
      { slug: 'uso-base-datos', name: 'Uso de la base de datos' },
      { slug: 'compras-mp-test', name: 'Presupuesto y cumplimiento MP', menu: 'Pruebas' },
      { slug: 'rotacion-gasto', name: 'Descargas de Compras', menu: 'Pruebas' },
      { slug: 'costos-productos-test', name: 'Costos productos', menu: 'Pruebas' },
      { slug: 'costos-test', name: 'Costos', menu: 'Pruebas' },
      { slug: 'facturacion-productos-test', name: 'Facturación productos', menu: 'Pruebas' },
      { slug: 'mapa-destinos', name: 'Mapa de destinos', menu: 'Pruebas' },
      { slug: 'encuesta-ia', name: 'Encuesta IA', menu: 'Pruebas' },
      { slug: 'permisos-odoo', name: 'Permisos Odoo', menu: 'Pruebas' },
      { slug: 'diagrama-er', name: 'Diagrama ER', menu: 'Pruebas' },
      { slug: 'flujo', name: 'Flujo', menu: 'Pruebas' },
      { slug: 'colchon', name: 'Colchón', menu: 'Pruebas' },
      { slug: 'tiempos-nuevos', name: 'Tiempos nuevos', menu: 'Pruebas' },
      { slug: 'cruce-tiempos', name: 'Cruce tiempos', menu: 'Pruebas' },
    ],
  },
];

export function getArea(slug: string): AreaConfig | undefined {
  return AREAS.find((a) => a.slug === slug);
}

/** Every valid `area_slug` — reused to validate `permisos_modulo` rows against this config, both in the admin toggles form and in the middleware. */
export const AREA_SLUGS = AREAS.map((a) => a.slug);
