// Tipos y constantes del tab "Plan de ventas → compras de MP", sin dependencias de servidor: los usa también el navegador.

export type Origen = 'Local' | 'Brasil' | 'China';
export type Clase = 'A' | 'B' | 'C' | 'Sin consumo' | 'Nuevo';
export const ESTADOS = [
  'Bajo seguridad · hay que pedir',
  'Bajo seguridad · cubierto con OC',
  'Bajo punto de pedido',
  'En rango',
  'Exceso',
  'Agotándose',
  'Sin consumo',
  'Sin consumo ni stock',
  'Nuevo · sin historia',
] as const;
export type Estado = (typeof ESTADOS)[number];
export type CompraTipo = '+' | '−' | 'Importación';

export type Abast = 'Local' | 'Brasil' | 'China' | 'China c/ respaldo local';
export const ABASTECIMIENTOS: Abast[] = ['Local', 'Brasil', 'China', 'China c/ respaldo local'];

/** Parámetros de la política de inventario. Los editan Marly, Jacqueline o dev desde la web; los demás los ven en solo lectura. */
export interface ParametrosPolitica {
  leadTimeDias: Record<Abast, number>;
  seguridadSemanas: Record<Abast, Record<'A' | 'B' | 'C', number>>;
  claseAHasta: number;
  claseBHasta: number;
  /** Meses cerrados de historia con los que se calcula el coeficiente de consumo. */
  mesesHistoria: number;
  /** Ya no se usa (31/12/2026): el plazo de entrega de Odoo siempre le gana a la planilla. Queda por las políticas guardadas. */
  leadTimeDesdeOdoo: boolean;
  /** Drivers de grupo (hoja ABC, sección «Drivers»): cuánto se proyecta consumir por mes de cada grupo, que después se reparte entre sus insumos. */
  /** Pocket x18: unidades por mes. */
  pocketPorMes: number;
  /** EPS: unidades por semana (el cálculo lo pasa a mes × 52/12). */
  epsPorSemana: number;
  /** Sommier: fracción de las ventas de colchones que lleva sommier (0,15 = 15 %). */
  pctSommier: number;
  /** Tela living: metros por sillón equivalente producido. */
  metrosTelaPorSillon: number;
}

/** Valores de arranque: los mismos de la hoja ABC de la planilla Presupuesto_MP_Compras (sección 2). */
export const POLITICA: ParametrosPolitica = {
  leadTimeDias: { Local: 14, Brasil: 40, China: 90, 'China c/ respaldo local': 90 },
  seguridadSemanas: {
    Local: { A: 1, B: 2, C: 4 },
    Brasil: { A: 4, B: 4, C: 4 },
    China: { A: 6, B: 6, C: 6 },
    'China c/ respaldo local': { A: 2, B: 2, C: 4 },
  },
  claseAHasta: 0.8,
  claseBHasta: 0.95,
  mesesHistoria: 4,
  leadTimeDesdeOdoo: false,
  // Copiados de la planilla (parametros de src/data/plan-compras-politica.json): 600 pocket/mes, 150 EPS/semana, 15 % sommier, 10,2041 m por sillón.
  pocketPorMes: 600,
  epsPorSemana: 150,
  pctSommier: 0.15,
  metrosTelaPorSillon: 10.2041,
};

/** Excepción de un insumo (ej. MDF): cada campo cargado le gana a Odoo, a la planilla y a la política. */
export interface ExcepcionInsumo {
  productId: number;
  nombre: string;
  leadTimeDias: number | null;
  seguridadSemanas: number | null;
  claseFija: 'A' | 'B' | 'C' | null;
  multiplo: number | null;
  minimoCompra: number | null;
  coeficiente: number | null;
  minFijo: number | null;
  maxFijo: number | null;
  noExportar: boolean;
  motivo: string;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
}

export type DeDonde = 'Excepción' | 'Odoo' | 'Planilla' | 'Política' | 'Calculado';
/** De dónde sale un dato del insumo, con el detalle de qué se cruzó con qué (para el hover). */
export interface Fuente {
  de: DeDonde;
  detalle: string;
}

export interface LeadTimeReal {
  /** OC recibidas en el período. */
  n: number;
  mediana: number;
  /** 8 de cada 10 OC llegaron en estos días o menos. */
  p80: number;
  max: number;
  /** OC que tardaron más que el lead time que usa el plan. */
  tarde: number;
  /** true si el p80 supera en más de 20 % (y 3 días) al lead time que usa el plan: conviene revisarlo. */
  masLento: boolean;
  desde: string;
}

/** Regla de reabastecimiento del producto en Odoo hoy (stock.warehouse.orderpoint). */
export interface ReglaOdoo {
  id: number;
  ubicacion: string;
  min: number;
  max: number;
  multiplo: number;
  trigger: string;
  modificadoPor: string;
  modificadoEn: string;
}

export interface PlanMes {
  mes: string; // AAAA-MM
  etiqueta: string; // "Dic 26"
  /** Fracción del mes que falta (1 = mes completo; el mes en curso, por días hábiles). */
  factor: number;
  produccionColchones: number;
  produccionSillones: number;
  ventasColchones: number;
  /** false si la hoja del año todavía no existe en Odoo: ese mes queda en 0. */
  conPlan: boolean;
}

export interface FilaInsumo {
  productId: number;
  nombre: string;
  categoria: string;
  tipo: 'Materia Prima' | 'Reventa';
  origen: Origen;
  /** Origen con respaldo («China c/ respaldo local»), tal como lo usa la política. */
  abastecimiento: string;
  proveedor: string;
  compraTipo: CompraTipo;
  /** Parte que se compra «en menos» (sin factura), de 0 a 1: campo «Porcentaje» (x_studio_porcentaje_1) de la ficha del proveedor en Odoo. 0 = todo en más. */
  pctMenos: number;
  /** De dónde salió pctMenos (para el hover). */
  pctMenosDetalle: string;
  /** De dónde salió la condición de pago de las compras nuevas (término de Odoo, planilla o defecto). */
  condicionPago: string;
  /** Condición de la parte en menos: término del proveedor en la empresa Presupuesto de Odoo (si no tiene, la misma que en más). */
  condicionPagoMenos: string;
  diasPagoMenos: number;
  pctEmitirMenos: number;
  /** false si el insumo no está en la política cargada por Compras (entra como «Nuevo»). */
  enPolitica: boolean;
  metodo: string;
  driver: string;
  clase: Clase;
  costo: number;
  /** Unidad de medida de Odoo (u, m, kg…). */
  unidad: string;
  stock: number;
  /** OC por llegar en los 4 primeros meses del horizonte (u). */
  ocLlegan: number[];
  ocEnCamino: number;
  /** OC de Odoo con saldo pendiente de recibir (una por línea de OC), ordenadas por fecha de llegada. */
  ocLista: OcPendienteInsumo[];
  /** Precio del proveedor principal y del local/respaldo (null si el insumo no tiene respaldo). */
  precioPrincipal: PrecioCompra;
  precioRespaldo: PrecioCompra | null;
  /** Todas las líneas de la pestaña Compra del producto en Odoo. */
  proveedoresOdoo: ProveedorOdoo[];
  /** Compra al llegar, OC a emitir y OC por llegar valorizadas: principal y respaldo cada uno a su precio; lo ya pedido, al precio de sus OC. */
  compraPesos: number[];
  ocEmitirPesos: number[];
  ocLleganPesos: number[];
  /** Consumo histórico de los meses cerrados de la historia (u) y coeficiente (u por unidad del driver). */
  consumoHistorico: number;
  /** Consumo histórico mes por mes (mismo orden que `historia.meses`). */
  consumoHistoricoMeses?: number[];
  coeficiente: number;
  /** Por mes del horizonte (13 meses, del mes en curso a dic del año siguiente). */
  consumo: number[];
  compra: number[];
  ocEmitir: number[];
  stockCierre: number[];
  /** Parte de la compra que se cubre con el respaldo (urgencia), por mes (u). */
  respaldo: number[];
  /** Meses del horizonte que cubre el stock con lo ya pedido, sin compras nuevas, y la alerta de quiebre ('' si no hay). */
  mesesCubiertos: number;
  alertaQuiebre: string;
  /** Por qué está inmovilizado el capital ('' si no lo está). */
  motivoInmovilizado: string;
  /** Pago ($) de cada mes del horizonte y, al final, lo que se paga después (14 valores). */
  pago: number[];
  /** El pago separado: la parte en más (con IVA salvo importación) y la parte en menos (sin IVA). */
  pagoMas: number[];
  pagoMenos: number[];
  /** Presupuesto (u) por mes del horizonte: OC ya emitidas que llegan + compra nueva (consumo + seguridad − stock al cierre del mes anterior − esas OC, al lote y mínimo de compra). */
  presupuesto: number[];
  /** Stock al cierre de cada mes con ese presupuesto. */
  presupuestoCierre: number[];
  /** Stock de seguridad que el presupuesto deja al cierre de cada mes. */
  presupuestoSeguridad?: number[];
  /** Presupuesto ($): pago de las OC ya emitidas (como en «Pago») + compra nueva × costo según la condición del proveedor (14 valores, el último = después del horizonte). */
  presupuestoPagoMas: number[];
  presupuestoPagoMenos: number[];
  /** De eso, el pago de las OC ya emitidas (todo el insumo, sin IVA). */
  presupuestoPagoOc: number[];
  /** Pago del presupuesto (más + menos) sin IVA, y de eso lo de OC ya emitidas: lo usa Compras > Cumplimiento presupuesto. */
  presupuestoPagoSinIva: number[];
  presupuestoPagoOcSinIva: number[];
  /** Unidades de OC ya emitidas que se pagan en cada mes, parte en más y en menos (para el hover). */
  presupuestoOcUMas?: number[];
  presupuestoOcUMenos?: number[];
  /** Unidades en menos por mes: del presupuesto (OC con el % de su proveedor + compra nueva con el del principal) y de las OC por llegar. */
  presupuestoUMenos?: number[];
  /** Lo que se debe a los proveedores de este insumo por mes de pago (facturas sin pagar de Odoo, solo materia prima): + Frontera Living, − Presupuesto. Lo vencido cae en el primer mes. */
  deudaMas?: number[];
  deudaMenos?: number[];
  deudaFacturas?: DeudaFacturaFila[];
  ocLleganMenos?: number[];
  diasPago: number;
  /** Parte de la compra que se paga al emitir la OC (0 a 1). */
  pctEmitir: number;
  consumoHorizontePesos: number;
  leadTimeDias: number;
  seguridadSemanas: number;
  seguridadU: number;
  puntoPedidoU: number;
  /** Mínimo y máximo para la regla de reabastecimiento de Odoo (máximo = punto de pedido + 1 mes de consumo). */
  minimo: number;
  maximo: number;
  /** Múltiplo y mínimo por compra que usó el motor (0 = sin múltiplo / sin mínimo). */
  multiplo: number;
  minimoCompra: number;
  /** De dónde sale cada dato de la política del insumo. */
  fuentes: { leadTime: Fuente; seguridad: Fuente; clase: Fuente; multiplo: Fuente; minimoCompra: Fuente; coeficiente: Fuente; minMax: Fuente };
  excepcion: ExcepcionInsumo | null;
  reglaOdoo: ReglaOdoo | null;
  /** Plazo real de entrega medido en Odoo (confirmación de la OC → primer remito), últimos 12 meses. null si no hubo compras. */
  leadTimeReal: LeadTimeReal | null;
  /** Si su mín/máx se propone para mandar a Odoo (y por qué no, si no). */
  exportable: boolean;
  motivoNoExportable: string;
  stockPesos: number;
  /** Lo que falta para llegar a la seguridad ($) y el capital inmovilizado: lo que sobra ($). */
  faltaPesos: number;
  sobraPesos: number;
  estado: Estado;
}

/** OC de importación todavía en camino, por fecha prevista de llegada (valor a costo vigente). */
/** Precio al que se compra un insumo a un proveedor (para valorizar compras, OC y pago; el stock se sigue valuando al costo). */
export interface PrecioCompra {
  proveedor: string;
  precio: number;
  moneda: 'ARS' | 'USD';
  /** Precio en pesos (USD × tipo de cambio de Odoo). */
  precioArs: number;
  /** De dónde sale: precio del proveedor en la pestaña Compra del producto, costo del producto en Odoo, o editado en la web. */
  de: 'Proveedor en Odoo' | 'Costo Odoo' | 'Editado';
  /** Lo que dice Odoo (para mostrar al lado del editado). */
  odoo: { precio: number; moneda: 'ARS' | 'USD'; detalle: string };
  editado: { por: string | null; en: string | null; motivo: string } | null;
}

/** Una línea de la pestaña Compra del producto en Odoo (product.supplierinfo). */
export interface ProveedorOdoo {
  proveedor: string;
  precio: number;
  moneda: 'ARS' | 'USD';
  plazo: number;
}

export interface OcPendienteInsumo {
  orden: string;
  proveedor: string;
  /** % en menos del proveedor de esta OC (campo «Porcentaje» de su ficha en Odoo), de 0 a 1. */
  pctMenos?: number;
  /** Pendiente de recibir, en la unidad del producto. */
  pendiente: number;
  pedida: number;
  /** date_planned de la línea de la OC (AAAA-MM-DD). */
  llegada: string;
  /** Remito de entrada abierto y su fecha programada, si hay. */
  remito: string;
  remitoFecha: string;
}

export interface OcImportacion {
  orden: string;
  proveedor: string;
  insumo: string;
  llegada: string;
  pendiente: number;
  valor: number;
  condicion: string;
}

/** Línea de OC que el plan NO cuenta (OC de la lista de vencidas que pasó Compras, con fecha prevista ya pasada). */
export interface OcIgnoradaLinea {
  orden: string;
  proveedor: string;
  insumo: string;
  fechaPrevista: string;
  pendiente: number;
  /** pendiente × costo del producto. */
  valor: number;
  /** Remito de entrada abierto en Odoo (sí cuenta en el «entrante» de Odoo, el plan lo descuenta). */
  remito: string;
}

export interface OcIgnoradas {
  fuente: string;
  motivo: string;
  lineas: OcIgnoradaLinea[];
  /** OC de la lista que ya no tienen saldo vencido en Odoo (se recibieron, cancelaron o se les actualizó la fecha). */
  sinSaldo: string[];
  /** Total de OC en la lista. */
  totalLista: number;
}

/** Una factura del Excel «Pagos por mes» de Compras, en la parte que le toca a un insumo (o a «Otros»). */
export interface DeudaFacturaFila { factura: string; proveedor: string; parte: '+' | '−'; vence: string; mesPago: string; mes: number; importe: number }

export interface PlanComprasMp {
  generado: string;
  /** OC vencidas que se ignoran en el plan, presupuesto e inventario. */
  ocIgnoradas: OcIgnoradas;
  meses: PlanMes[];
  historia: { meses: string[]; produccionColchones: number; produccionSillones: number; /** Producción por mes de la historia (mismo orden que `meses`). */ colchonesPorMes?: number[]; sillonesPorMes?: number[] };
  filas: FilaInsumo[];
  ocImportacion: OcImportacion[];
  politica: ParametrosPolitica;
  /** De dónde salen los parámetros: la tabla de Supabase (editada) o los valores de la planilla. */
  politicaOrigen: { editada: boolean; actualizadoPor: string | null; actualizadoEn: string | null; tablaDisponible: boolean };
  excepciones: ExcepcionInsumo[];
  /** Pesos por dólar de Odoo (res.currency USD, inverse_rate). */
  tipoCambioUsd: number;
  /** Lo que se debe del Excel «Pagos por mes» que no es materia prima del plan (fila «Otros»). */
  deudaOtros?: { mas: number[]; menos: number[]; facturas: DeudaFacturaFila[] };
  /** Fecha de los Excel de «Pagos por mes» cargados. */
  deudaFecha?: string;
  /** false si falta crear la tabla de precios editados (docs/plan-compras-precios.sql). */
  preciosEditablesDisponible: boolean;
  avisos: string[];
  /** Insumos de la planilla que no aparecen en Odoo (archivados sin stock o con otro nombre): quedan afuera del plan. */
  sinCruce: { nombre: string; categoria: string; origen: string; metodo: string; /** IDs de Odoo cuando hay varios productos con el mismo nombre (no se sabe cuál es). */ repetidoEnOdoo: number[] }[];
  /** Lo agrega la API según quién mira: Marly, Jacqueline o dev editan la política. */
  puedeEditar?: boolean;
}

/** Lo que necesita el formulario de excepción (sirve tanto desde el plan como desde Mín/máx a Odoo). */
export type FilaExcepcion = Pick<FilaInsumo, 'productId' | 'nombre' | 'clase' | 'excepcion' | 'leadTimeDias' | 'seguridadSemanas' | 'multiplo' | 'minimoCompra' | 'coeficiente' | 'minimo' | 'maximo' | 'fuentes' | 'leadTimeReal' | 'reglaOdoo'>;
