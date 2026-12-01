/**
 * Tablero del Sistema de Gestión de la Calidad (ISO 9001), heredero de la planilla
 * "Predictiva SGC" de Google Sheets. Cada sección se guarda como un documento
 * JSON en Supabase (tabla calidad_sgc, ver docs/calidad-sgc-schema.sql).
 */

/** Estado de una actividad del SGC en un área (o de un ítem de checklist). */
export type EstadoItem = 'terminado' | 'en_proceso' | 'pendiente' | 'na' | 'revisar';

export interface Fase {
  id: 1 | 2 | 3 | 4;
  nombre: string;
  /** Peso de la fase en el avance de un área (los cuatro suman 1). Sale de la columna "Peso sugerido" de la planilla. */
  peso: number;
}

export const FASES: Fase[] = [
  { id: 1, nombre: 'Sensibilización', peso: 0.15 },
  { id: 2, nombre: 'Documentación', peso: 0.25 },
  { id: 3, nombre: 'Ejecución y control', peso: 0.4 },
  { id: 4, nombre: 'Verificación', peso: 0.2 },
];

export interface Actividad {
  id: string;
  corto: string;
  nombre: string;
  fase: Fase['id'];
}

/** Las 17 columnas de la planilla, agrupadas por fase de implementación. */
export const ACTIVIDADES: Actividad[] = [
  { id: 'capac_sgc', corto: 'Capac. SGC', nombre: 'Capacitación de SGC', fase: 1 },
  { id: 'capac_politica', corto: 'Capac. política', nombre: 'Capacitación al personal sobre la Política', fase: 1 },
  { id: 'capac_proc', corto: 'Capac. proced.', nombre: 'Capacitación sobre procedimientos, instructivos, registros y especificaciones', fase: 1 },
  { id: 'procedimiento', corto: 'Procedimiento', nombre: 'Procedimiento listo', fase: 2 },
  { id: 'listado_instructivos', corto: 'Instructivos', nombre: 'Cuentan con el listado de instructivos y especificaciones o criterios', fase: 2 },
  { id: 'listado_registros', corto: 'Registros', nombre: 'Cuentan con el listado de registros bajo el SGC', fase: 2 },
  { id: 'doc_interna', corto: 'Doc. interna', nombre: 'Se encuentra armada la documentación interna', fase: 2 },
  { id: 'aplic_nc', corto: 'Proc. N/C', nombre: 'Aplicación del procedimiento de No Conformidades', fase: 3 },
  { id: 'controles', corto: 'Controles', nombre: 'Están establecidos los controles que se deben hacer en cada área / línea de producción', fase: 3 },
  { id: 'manual_sgi', corto: 'Manual SGI', nombre: 'Bajar a las áreas el manual del SGI (Calidad y H&S)', fase: 3 },
  { id: 'rxd', corto: 'RxD', nombre: 'Organizar el trabajo para la devolución de la Revisión por la Dirección', fase: 3 },
  { id: 'eval_proveedores', corto: 'Eval. proveed.', nombre: 'Evaluación a proveedores', fase: 3 },
  { id: 'satisf_interno', corto: 'Satisf. interna', nombre: 'Medición de satisfacción al cliente interno', fase: 3 },
  { id: 'satisf_externo', corto: 'Satisf. externa', nombre: 'Medición de satisfacción al cliente externo', fase: 3 },
  { id: 'eval_riesgo', corto: 'Riesgos', nombre: 'Está medida la evaluación de riesgo', fase: 3 },
  { id: 'indicadores', corto: 'Indicadores', nombre: 'Implementación de indicadores del área', fase: 4 },
  { id: 'auditada', corto: 'Auditada', nombre: 'Área auditada internamente', fase: 4 },
];

export interface AreaSgc {
  id: string;
  nombre: string;
  /** actividad.id → estado; null o ausente = todavía no cargado. */
  estados: Record<string, EstadoItem | null>;
}

export interface MatrizSgc {
  areas: AreaSgc[];
  /** "YYYY-MM" → % de implementación total registrado ese mes (se actualiza solo al guardar). */
  historial: Record<string, number>;
}

export type TipoHallazgo = 'nc' | 'obs' | 'om';
export type EstadoHallazgo = 'sin_tratamiento' | 'en_proceso' | 'finalizado';
/** Matriz impacto / esfuerzo de la hoja "Status auditorías". */
export type Esfuerzo = 'ganancia_rapida' | 'oportunidad' | 'menor_ganancia' | 'descartar';

export interface Hallazgo {
  id: string;
  numero: string;
  /** ISO yyyy-mm-dd de la auditoría. */
  fecha: string | null;
  origen: string;
  requisito: string;
  tipo: TipoHallazgo;
  descripcion: string;
  responsable: string;
  impacto: string;
  esfuerzo: Esfuerzo | null;
  estado: EstadoHallazgo;
  /** N° de REP / A3 asociado, texto libre. */
  rep: string;
  // Tratamiento (hoja "No conformidades generales", formulario 8.7.1). Opcionales: los hallazgos viejos no los tienen.
  costoNoCalidad?: SiNo;
  /** ¿Necesita análisis de causa (5 porqué, espina de pescado)? */
  analisisCausa?: SiNo;
  accionInmediata?: string;
  accionCorrectiva?: string;
  codigoAccion?: string;
  acEstado?: 'abierta' | 'cerrada' | '';
  accionPreventiva?: string;
  inversion?: SiNo;
  /** Qué tipo de inversión / observaciones. */
  inversionDetalle?: string;
  eficacia?: Eficacia;
}

export type SiNo = 'si' | 'no' | '';
export type Eficacia = 'satisfactoria' | 'no_satisfactoria' | 'en_proceso' | '';

export type EstadoAccion = 'pendiente' | 'en_proceso' | 'finalizado';

export interface Accion {
  id: string;
  fechaReunion: string | null;
  actividad: string;
  accion: string;
  indicador: string;
  responsable: string;
  fechaCompromiso: string | null;
  /** Para tareas recurrentes sin fecha fija ("semanal", "a fin de mes"). */
  frecuencia: string;
  estado: EstadoAccion;
}

export interface ItemCheck {
  id: string;
  nombre: string;
  grupo: string;
  estado: EstadoItem | null;
  nota: string;
}

export interface SgcDatos {
  general: MatrizSgc;
  colchones: MatrizSgc;
  hallazgos: Hallazgo[];
  acciones: Accion[];
  recall: ItemCheck[];
  procedimientos: ItemCheck[];
}

export type SeccionSgc = keyof SgcDatos;
export const SECCIONES: SeccionSgc[] = ['general', 'colchones', 'hallazgos', 'acciones', 'recall', 'procedimientos'];

/** Foto del tablero al cierre de un mes (tabla calidad_sgc_cierres). Las secciones pueden faltar si nunca se guardaron. */
export interface CierreSgc {
  /** "YYYY-MM" */
  mes: string;
  datos: Partial<SgcDatos>;
  cerradoPor: string | null;
  cerradoEn: string;
  /** Lo cerró el cron de fin de mes (y no una persona con el botón). */
  automatico: boolean;
  /** Se cerró después de terminado el mes: puede incluir cambios de los primeros días del mes siguiente. */
  tardio: boolean;
}

export interface CierresSgc {
  disponible: boolean;
  cierres: CierreSgc[];
}

/** Respuesta de GET /api/calidad-sgc: solo las secciones que ya se guardaron alguna vez. */
export interface SgcGuardado {
  disponible: boolean;
  secciones: Partial<Record<SeccionSgc, { datos: unknown; actualizadoPor: string | null; updatedAt: string }>>;
}
