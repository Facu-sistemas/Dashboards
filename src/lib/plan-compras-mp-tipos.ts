// Tipos y constantes del tab "Plan de ventas → compras de MP", sin dependencias de servidor: los usa también el navegador.

export type Origen = 'Local' | 'Brasil' | 'China';
export type Clase = 'A' | 'B' | 'C' | 'Sin consumo';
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

/** Parámetros de la política (los mismos de la hoja ABC de la planilla, sección 2). */
export const POLITICA = {
  leadTimeDias: { Local: 14, Brasil: 40, China: 90, 'China c/ respaldo local': 90 } as Record<string, number>,
  seguridadSemanas: {
    Local: { A: 1, B: 2, C: 4 },
    Brasil: { A: 4, B: 4, C: 4 },
    China: { A: 6, B: 6, C: 6 },
    'China c/ respaldo local': { A: 2, B: 2, C: 4 },
  } as Record<string, Record<'A' | 'B' | 'C', number>>,
  claseAHasta: 0.8,
  claseBHasta: 0.95,
  /** Meses de historia con los que se calcula el coeficiente de consumo. */
  mesesHistoria: 4,
};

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
  /** false si el insumo no está en la política cargada por Compras (entra como «Nuevo»). */
  enPolitica: boolean;
  metodo: string;
  driver: string;
  clase: Clase;
  costo: number;
  stock: number;
  /** OC por llegar en los 4 primeros meses del horizonte (u). */
  ocLlegan: number[];
  ocEnCamino: number;
  /** Consumo histórico de los meses cerrados de la historia (u) y coeficiente (u por unidad del driver). */
  consumoHistorico: number;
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
  stockPesos: number;
  /** Lo que falta para llegar a la seguridad ($) y el capital inmovilizado: lo que sobra ($). */
  faltaPesos: number;
  sobraPesos: number;
  estado: Estado;
}

/** OC de importación todavía en camino, por fecha prevista de llegada (valor a costo vigente). */
export interface OcImportacion {
  orden: string;
  proveedor: string;
  insumo: string;
  llegada: string;
  pendiente: number;
  valor: number;
  condicion: string;
}

export interface PlanComprasMp {
  generado: string;
  meses: PlanMes[];
  historia: { meses: string[]; produccionColchones: number; produccionSillones: number };
  filas: FilaInsumo[];
  ocImportacion: OcImportacion[];
  politica: typeof POLITICA;
  avisos: string[];
}
