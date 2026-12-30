import { semaforoSgc, type Semaforo } from './sgc-calc';

export type TipoAuditoria = 'interior' | 'exterior';
/** 1 = Selección (Clasificar), 2 = Orden, 3 = Limpieza, 4 = Estandarización (solo la Línea 4S). */
export type NumS = 1 | 2 | 3 | 4;
/** Línea 3S = el resto de la planta; Línea 4S = las áreas de AREAS_4S, que además se evalúan en la 4ª S. */
export type Linea = '3s' | '4s';
export type Puntaje = number | 'na';

export interface Auditoria {
  id: string;
  tipo: TipoAuditoria;
  area: string;
  fecha: string; // YYYY-MM-DD
  auditor: string;
  responsable: string;
  /** Ítem → 1..5 o 'na'. Un ítem ausente = todavía sin evaluar. */
  puntajes: Record<string, Puntaje>;
  /** % cargado a mano cuando no hay detalle por ítem (puntajes vacío). */
  manual: number | null;
  observaciones: string;
}
export interface S5Guardado {
  disponible: boolean;
  auditorias: Auditoria[];
  /** Objetivos mensuales del tablero de Odoo (solo en la respuesta del API). */
  objetivos?: Objetivos5s;
}

export const NOMBRE_S: Record<NumS, { corto: string; nombre: string; hint: string }> = {
  1: { corto: '1S', nombre: 'Selección', hint: '1S · Seleccionar: sacar lo que no hace falta y dejar solo lo necesario' },
  2: { corto: '2S', nombre: 'Orden', hint: '2S · Ordenar: un lugar para cada cosa, identificado y demarcado' },
  3: { corto: '3S', nombre: 'Limpieza', hint: '3S · Limpiar: estado de pisos, paredes, máquinas y elementos de limpieza' },
  4: { corto: '4S', nombre: 'Estandarización', hint: '4S · Estandarizar: que lo logrado en 1S, 2S y 3S esté definido, a la vista y se mantenga. Solo las áreas de la Línea 4S' },
};

export interface ItemS5 {
  id: string;
  s: NumS;
  grupo: string;
  texto: string;
  /** Qué significa cada puntaje (1 a 5) en este criterio, si la planilla lo define. */
  escala?: [string, string, string, string, string];
  /** Ponderación del criterio (columna "Ponderación" de la hoja Criterios Seleccionar). Sin dato = 1. */
  peso?: number;
}
const it = (id: string, s: NumS, grupo: string, texto: string, peso = 1): ItemS5 => ({ id, s, grupo, texto, peso });
/** Ponderación de un ítem: 1 si la planilla no define otra. */
export const pesoItem = (i: Pick<ItemS5, 'peso'>) => i.peso ?? 1;
/**
 * Criterios de Selección de la planilla interior que, si los dos puntúan 1, reprueban la auditoría: la 1ª pregunta (máquinas y equipos
 * innecesarios o sin operar) y la 5ª (objetos, chatarra o basura en el piso y pasillos de tránsito), porque pueden provocar accidentes.
 * Solo rige para la planilla interior (los galpones y el exterior tienen otros criterios).
 */
export const CRITICOS_SELECCION = ['i1', 'i5'] as const;

/**
 * Planilla de evaluación interior (22 ítems: 8 de Selección, 7 de Orden y 7 de Limpieza).
 * Los dos primeros criterios de Selección ponderan doble (hoja "Criterios Seleccionar", vigencia 18/11/2026): Selección pasa de 40 a 50 puntos.
 */
export const ITEMS_INTERIOR: ItemS5[] = [
  it('i1', 1, 'Generales', '¿Todas las máquinas y equipos son necesarios? ¿Están operables?', 2),
  it('i2', 1, 'Generales', '¿Hay materiales obsoletos o productos innecesarios? ¿Son descartables?', 2),
  it('i3', 1, 'Generales', '¿Hay documentación compartida en el sector? ¿Se utiliza con frecuencia?'),
  it('i4', 1, 'Generales', '¿Se encuentran elementos que debieran pertenecer a otro sector?'),
  it('i5', 1, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura (restos de comida, papeles) en el piso y pasillos de tránsito?'),
  it('i6', 1, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura sobre los equipos o mesa de trabajo?'),
  it('i7', 1, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura en armarios y estanterías?'),
  it('i8', 1, 'Puesto', '¿Hay materiales, materia prima y/o insumos en las cantidades necesarias?'),
  it('i9', 2, 'Generales', '¿Están ordenados los cables y las mangueras?'),
  it('i10', 2, 'Generales', '¿Es fácil identificar y ubicar los elementos de seguridad?'),
  it('i11', 2, 'Generales', '¿Hay objetos sobre armarios y equipos?'),
  it('i12', 2, 'Generales', '¿Están definidas las ubicaciones de máquinas y existen sectorizaciones?'),
  it('i13', 2, 'Puesto', '¿Cómo es la localización de herramientas, materiales y equipos?'),
  it('i14', 2, 'Puesto', '¿Hay lugares específicos para archivo, papelería, registros y documentación?'),
  it('i15', 2, 'Puesto', '¿Los sectores, máquinas e instalaciones (cañerías, paredes, mesas, armarios, tableros, carteles, cestos) están identificados, ubicados, demarcados y señalizados?'),
  it('i16', 3, 'Generales', 'Estado de techos, paredes y pisos. Elementos de limpieza.'),
  it('i17', 3, 'Generales', 'Estado de máquinas y equipos.'),
  it('i18', 3, 'Generales', '¿Están ordenados los elementos de limpieza?'),
  it('i19', 3, 'Generales', '¿Están identificados los desperdicios y el scrap?'),
  it('i20', 3, 'Puesto', '¿Hay objetos innecesarios, chatarra y/o basura (restos de comida, papeles) en el piso?'),
  it('i21', 3, 'Puesto', '¿Cuál es el grado de limpieza de los sectores comunes?'),
  it('i22', 3, 'Puesto', 'Estado de armarios, estanterías, mesas, sillas y herramientas.'),
];

/** Planilla de auditoría exterior (10 ítems → 50 puntos máximo por sector y semana). */
export const ITEMS_EXTERIOR: ItemS5[] = [
  it('e1', 1, 'Selección', '¿Hay elementos innecesarios por el predio (pallets rotos, chatarra, basura)?'),
  it('e2', 1, 'Selección', '¿Hay elementos que pertenecen al sector productivo a la intemperie?'),
  it('e3', 2, 'Orden', '¿Hay un lugar para cada cosa y están identificadas?'),
  it('e4', 2, 'Orden', 'Los caminos de circulación de vehículos, ¿están libres y señalizados?'),
  it('e5', 3, 'Limpieza', 'Limpieza de paredes y portones que dan al exterior (20 portones)'),
  it('e6', 3, 'Limpieza', 'Condiciones edilicias de paredes y portones que dan al exterior'),
  it('e7', 3, 'Limpieza', 'Luminarias'),
  it('e8', 3, 'Limpieza', 'Estado de máquinas y equipos de limpieza para exteriores'),
  it('e9', 3, 'Limpieza', 'Situación de malezas'),
  it('e10', 3, 'Limpieza', 'Situación de desagües'),
];
/**
 * Planilla propia de los galpones (hoja "Criterios PARA GALPONES S-O-L": 4 de Selección, 4 de Orden y 4 de Limpieza).
 * En las áreas de AREAS_GALPON reemplaza a la planilla interior; la 4S se agrega igual si el área es de la Línea 4S.
 */
export const ITEMS_GALPON: ItemS5[] = [
  { id: 'g1', s: 1, grupo: 'Puesto', texto: '¿Hay materiales obsoletos o productos innecesarios? ¿Son descartables?', escala: [
    'Hay materiales obsoletos, innecesarios y no son descartables, ocupando un lugar que se necesita.',
    'Hay materiales obsoletos, innecesarios apartados para retirar del sector.',
    'No hay materiales obsoletos, pero sí productos que no se usan ese día en producción y en grandes cantidades.',
    'No hay materiales ni productos innecesarios, pero falta identificación.',
    'Los materiales que hay se encuentran identificados respetando kanban.',
  ] },
  { id: 'g2', s: 1, grupo: 'Puesto', texto: '¿Se encuentran elementos que debieran pertenecer a otro sector?', escala: [
    'Sí hay, y más de 5 unidades.',
    'Hay, y ocupan lugares necesarios para los elementos de la línea.',
    'Hay, sin perjudicar la circulación.',
    'Hay, que se usan en las líneas compartidas; cuando se termina su uso se devuelven.',
    'Solo hay elementos de líneas o áreas.',
  ] },
  { id: 'g3', s: 1, grupo: 'Puesto', texto: '¿Hay objetos innecesarios, chatarra y/o basura (restos de comida, papeles, etc.) en el piso y pasillos de tránsito?', escala: [
    'Hay, perjudicando la circulación con riesgo de provocar accidentes.',
    'Hay, perjudicando la circulación.',
    'Hay, sin perjudicar la circulación.',
    'Hay, sin perjudicar la circulación. Con indicación para moverlos.',
    'No hay. Pisos totalmente libres y demarcados.',
  ] },
  { id: 'g4', s: 1, grupo: 'Puesto', texto: '¿Existen materiales, materia prima, insumos y herramientas en las cantidades necesarias?', escala: [
    'No se sabe qué cantidades hay de materiales, M.P. y/o insumos.',
    'Hay materiales, M.P. y/o insumos en exceso; se tiene conocimiento de las cantidades.',
    'Hay materiales, M.P. y/o insumos en exceso; no están definidos los máximos y mínimos.',
    'Hay materiales, M.P. y/o insumos solo en las cantidades necesarias.',
    'Hay materiales, M.P. y/o insumos solo en las cantidades necesarias y con señales visuales de máximos y mínimos.',
  ] },
  { id: 'g5', s: 2, grupo: 'Generales', texto: '¿Se encuentran ordenados los cables y las mangueras?', escala: [
    'Hay cables y mangueras mezclados, largos más de lo necesario, con riesgo de provocar accidentes.',
    'Hay cables sueltos, cables colgando, mangueras sueltas en distintos lugares.',
    'Se tienen cables desconectados o fuera de uso en el sector, pero bien ubicados.',
    'Hay cables de aire comprimido demasiado largos, pero necesarios para el funcionamiento de la línea.',
    'El sector se encuentra 100% limpio, ordenado, cada cosa en su lugar, identificado.',
  ] },
  { id: 'g6', s: 2, grupo: 'Generales', texto: '¿Es fácil identificar y ubicar los elementos de seguridad?', escala: [
    'No hay elementos de seguridad.',
    'En el sector se encuentran pocos elementos de H&S identificados.',
    'En el sector no están identificados los elementos de H&S.',
    'Los colaboradores no tienen sus EPP; en el sector están identificados los elementos de H&S.',
    'Cada colaborador tiene sus EPP; en el sector están identificados los elementos de H&S.',
  ] },
  { id: 'g7', s: 2, grupo: 'Generales', texto: '¿Están definidas las ubicaciones de la MP y existen sectorizaciones?', escala: [
    'No, y junto al área hay maquinarias en desuso.',
    'Hay máquinas en desuso ocupando espacios necesarios para producción o stocks.',
    'Se tiene la cantidad de MP para producir; no están identificadas ni delimitadas.',
    'Se tiene la cantidad de MP, están identificadas, no están delimitadas.',
    'Están definidas, delimitadas y en cantidades necesarias.',
  ] },
  { id: 'g8', s: 2, grupo: 'Generales', texto: '¿Los sectores, máquinas e instalaciones (cañerías, paredes, sillas, mesas, armarios, estanterías, tableros, carteles, cestos) están identificados, ubicados, demarcados y señalizados?', escala: [
    'No están identificados y no tienen lugar.',
    'Tienen asignada una ubicación. No identificados ni señalizados.',
    'No están identificados completamente todos los sectores y faltan identificar algunas herramientas; tienen asignada una ubicación, pero no está demarcada.',
    'No están identificados completamente todos los sectores; tienen asignada una ubicación demarcada.',
    'Todos están identificados, ubicados, demarcados y señalizados correctamente.',
  ] },
  { id: 'g9', s: 3, grupo: 'Generales', texto: 'Estado de techos y paredes. Elementos de limpieza.', escala: [
    'Techos y paredes deteriorados totalmente, sin pintar, oxidados, con manchas y sucios. Ventanas con vidrios rotos o remendados. No hay elementos de limpieza.',
    'Techos y paredes pintados, sucios, algunas chapas con óxido. Ventanas con vidrios sucios. Hay algunos elementos de limpieza.',
    'Techos y paredes limpios y pintados, sin chapas oxidadas. Ventanas con vidrios limpios. Todos los elementos de limpieza (no tienen lugar asignado).',
    'Techos y paredes limpios y pintados. Ventanas con vidrios limpios. Todos los elementos de limpieza tienen un lugar y están en el mismo.',
    'Techos y paredes limpios y pintados. Ventanas con vidrios limpios. Las actividades de limpieza dentro de un programa. Todos los elementos de limpieza tienen un lugar y están en él.',
  ] },
  { id: 'g10', s: 3, grupo: 'Generales', texto: 'Estado de pisos.', escala: [
    'Rotos, con riesgo de provocar accidentes. Sucios, con grasa, aceite, restos de basura, exceso de polvillo, etc. Se limpian esporádicamente.',
    'Sucios, con aceite y presencia de polvillo. Se limpian cuando se puede.',
    'Limpios el 50%. Actividades incluidas en el registro de mantenimiento diario.',
    'Limpios en un 90%, el resto con poco aceite. La rutina se cumple en un 80%.',
    'Todo está limpio. El programa se cumple totalmente.',
  ] },
  { id: 'g11', s: 3, grupo: 'Generales', texto: '¿Se encuentran ordenados los elementos de limpieza?', escala: [
    'No hay elementos de limpieza.',
    'Hay en exceso de una misma cosa, no se encuentran en buenas condiciones y faltan otras.',
    'Solo tienen escoba.',
    'Hay escoba y palita, pero no están en condiciones.',
    'Sí, ordenados, limpios e identificados para cada línea.',
  ] },
  { id: 'g12', s: 3, grupo: 'Generales', texto: '¿Cuál es el grado de limpieza de los sectores comunes?', escala: [
    'Inaceptable: no hay personal de limpieza ni áreas asignadas para ordenar y limpiar.',
    'Crítica: hay área asignada, pero no hay limpieza; polvillo y telas de araña permanentes.',
    'Media-alta: se limpia con frecuencia mayor a 6 meses.',
    'Media: se limpia con frecuencia mayor a 2 meses, no hay programa de limpieza.',
    'Se limpian bajo la frecuencia de un programa de limpieza.',
  ] },
];
export const AREAS_GALPON = ['Depósito de block espumas'];
/**
 * Criterios de la 4ª S (Estandarización), de la hoja "Criterios Estandarizar" de la planilla de Calidad (4 criterios → 20 puntos máximo).
 * Se agregan a la planilla interior SOLO en las áreas de AREAS_4S, así que el % de las demás áreas no cambia.
 * Guardan su puntaje dentro de `puntajes` como cualquier otro ítem (no hace falta tocar la base).
 * `escala` = qué significa cada puntaje (1 a 5) en ese criterio.
 */
export const ITEMS_4S: ItemS5[] = [
  {
    id: 'i23', s: 4, grupo: 'Estandarización',
    texto: 'Estandarización de la clasificación: clasificación, demarcación e identificación (áreas, productos, pisos, estanterías, cajones, etc.). ¿Los estándares son claros, visuales y están disponibles? ¿Se determinan responsables?',
    escala: [
      'Están establecidos los criterios de clasificación e identificación de materiales.',
      'Se han establecido los procedimientos de clasificación (criterio, ejecutantes, responsables, aprobaciones, etc.) y acciones a tomar, y son conocidos por todos los involucrados. Documentados.',
      'Se aplican los procedimientos en forma habitual.',
      'Se aplican los procedimientos en forma habitual. Están accesibles y visibles para todos.',
      'Se han introducido mejoras en los procedimientos y están documentadas e implementadas.',
    ],
  },
  {
    id: 'i24', s: 4, grupo: 'Estandarización',
    texto: 'Estandarización del orden: ¿existen planes estandarizados de limpieza, plan de acción, plan de mantenimiento y lubricación a intervalos definidos? ¿Se ven y se comprueban para su uso?',
    escala: [
      'Están establecidos los criterios para ordenamiento de elementos.',
      'Se han establecido los procedimientos de ordenamiento (criterio, ejecutantes, responsables, aprobaciones, etc.) y acciones a tomar, y son conocidos por todos los involucrados. Documentados.',
      'Se aplican los procedimientos en forma habitual. Se han fijado estándares de orden (fotos del lugar ordenado).',
      'Se aplican los procedimientos en forma habitual. Están accesibles y visibles para todos. Se han fijado estándares de orden (fotos del lugar ordenado).',
      'Se han introducido mejoras en los procedimientos y están documentadas e implementadas.',
    ],
  },
  {
    id: 'i25', s: 4, grupo: 'Estandarización',
    texto: 'Procedimiento de limpieza: ¿existen check-list o listas breves para la operación? ¿Estas instrucciones contienen peligros o reglas de conducta en situaciones imprevistas?',
    escala: [
      'Están establecidos los estándares de limpieza y documentados (fotos).',
      'Se han establecido los procedimientos de limpieza (frecuencia, horario, ejecutantes, responsables, manejo de residuos, etc.) y son conocidos por todos los involucrados. Documentados.',
      'Se aplican los procedimientos en forma habitual. Están accesibles y visibles para todos. Se ha desarrollado manual de limpieza.',
      'Se aplican los procedimientos en forma habitual. Están accesibles y visibles para todos. Se ha desarrollado manual de limpieza. Se implementan planillas de control.',
      'Se han introducido mejoras en los procedimientos y están documentadas e implementadas.',
    ],
  },
  {
    id: 'i26', s: 4, grupo: 'Estandarización',
    texto: '¿Están actualizados tableros, anuncios e indicadores? ¿Hay indicadores de implementación de 5S? ¿Existen formularios estandarizados (por ejemplo, planes de inspección, planes de acción, informes)?',
    escala: [
      'No hay planes de acción, indicadores ni tableros de nada.',
      'Hay indicadores que son llevados por personal externo o el responsable del sector. No hay indicadores de implementación de 5S. Puede haber planes de acciones e informes sin cumplimiento.',
      'Hay indicadores llevados por personal externo o el responsable del sector (hay planes de acciones e informes). Hay indicadores de implementación de 5S. Hay tablero visible, se actualiza con poca frecuencia.',
      'Hay indicadores llevados por personal externo o el responsable del sector, planes de acciones e informes. Hay indicadores de implementación de 5S. Hay tablero visible y ACTUALIZADO.',
      'Hay tableros con indicadores de gestión y de implementación de 5S y anuncios actualizados. Hay tablero visible. Participan los empleados mensualmente.',
    ],
  },
];
export const ITEMS: Record<TipoAuditoria, ItemS5[]> = { interior: ITEMS_INTERIOR, exterior: ITEMS_EXTERIOR };

/**
 * Áreas de la Línea 4S: se auditan en 1S, 2S, 3S y además 4S, y se siguen aparte (su propio promedio, gráficos y semáforo).
 * Para sumar o sacar un área de esta línea alcanza con tocar esta lista: el formulario, los ítems y el cálculo se acomodan solos.
 */
export const AREAS_4S = ['Almacén', 'Depósito producto terminado', 'Carga de mercadería Logística', 'Depósito de block espumas', 'Carga de camiones'];
export const es4S = (tipo: TipoAuditoria, area: string) => tipo === 'interior' && AREAS_4S.includes(area);
export const lineaDe = (tipo: TipoAuditoria, area: string): Linea => (es4S(tipo, area) ? '4s' : '3s');
/** Ítems de la planilla de un área: los galpones tienen la suya, y los interiores llevan los de 4S solo si son de la Línea 4S. */
export const itemsDe = (tipo: TipoAuditoria, area: string): ItemS5[] => {
  const base = tipo === 'interior' && AREAS_GALPON.includes(area) ? ITEMS_GALPON : ITEMS[tipo];
  return es4S(tipo, area) ? [...base, ...ITEMS_4S] : base;
};

/** Áreas de planta que se auditan por dentro (los nombres de la hoja "SEGUIMIENTO POR ÁREAS"). */
export const AREAS_INTERIOR = [
  'Almacén',
  'Depósito de block espumas',
  'Área producción espumado',
  'Área carpintería',
  'Tendido - armado',
  'Corte de poliéter living',
  'Living mesas de trabajo (costureras + líneas)',
  'Corte de poliéter colchones',
  'Armado de bandas - remallado',
  'Matelaseadoras + peladora',
  'Mesas de trabajo colchones + embaladora',
  'Depósito de materia prima de colchones',
  'Depósito producto terminado',
  'Carga de mercadería Logística',
  'Carga de camiones',
];
/** Sectores del predio que se auditan por fuera; el área "Exterior" del seguimiento es el promedio de todos. */
export const SECTORES_EXTERIOR = ['Norte', 'Este', 'Oeste', 'Sur', 'Carga de camiones'];
export const AREA_EXTERIOR = 'Exterior';

export const ESCALA = [
  { v: 1, hint: '1 · Muy mal' },
  { v: 2, hint: '2 · Mal' },
  { v: 3, hint: '3 · Regular' },
  { v: 4, hint: '4 · Bien' },
  { v: 5, hint: '5 · Excelente' },
];

// ---------- cálculo ----------

export interface ResultadoAuditoria {
  /** Peso (suma de ponderaciones) de los ítems puntuados de cada S. Con todos los pesos en 1 es la cantidad de ítems. */
  nS: Record<NumS, number>;
  /** Peso de los ítems puntuados y de toda la planilla: es cuánto pesa la auditoría en los promedios. */
  peso: number;
  pesoTotal: number;
  /** null = no se evaluó ningún ítem y tampoco hay % manual. */
  pct: number | null;
  porS: Record<NumS, number | null>;
  /** Cantidad de ítems puntuados y de ítems de la planilla (para mostrar "x/y"). */
  evaluados: number;
  total: number;
  /** Hubo detalle por ítem (si no, el % salió de la carga manual). */
  detalle: boolean;
  /** Los dos criterios críticos de Selección (CRITICOS_SELECCION) puntuaron 1: la auditoría se considera reprobada aunque el % sea alto. */
  reprobada: boolean;
}

/** [puntaje, peso][] → % ponderado: Σ puntaje × peso / (5 × Σ peso). */
const pctDe = (vals: [number, number][]) => {
  const peso = vals.reduce((t, [, w]) => t + w, 0);
  return peso ? (vals.reduce((t, [p, w]) => t + p * w, 0) / (5 * peso)) * 100 : null;
};

/** % = puntos ponderados obtenidos / (5 × peso de los ítems evaluados). Los "No aplica" y los ítems sin cargar no suman ni restan. */
export function calcAuditoria(a: Pick<Auditoria, 'tipo' | 'area' | 'puntajes' | 'manual'>): ResultadoAuditoria {
  const items = itemsDe(a.tipo, a.area);
  const vals: [number, number][] = [];
  const porS: Record<NumS, [number, number][]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const i of items) {
    const p = a.puntajes[i.id];
    if (typeof p === 'number' && p >= 1 && p <= 5) {
      vals.push([p, pesoItem(i)]);
      porS[i.s].push([p, pesoItem(i)]);
    }
  }
  const pesoDeS = (s: NumS) => porS[s].reduce((t, [, w]) => t + w, 0);
  const pesoTotal = items.reduce((t, i) => t + pesoItem(i), 0);
  if (!vals.length)
    return { pct: a.manual, porS: { 1: null, 2: null, 3: null, 4: null }, nS: { 1: 0, 2: 0, 3: 0, 4: 0 }, peso: 0, pesoTotal, evaluados: 0, total: items.length, detalle: false, reprobada: false };
  const reprobada = a.tipo === 'interior' && !AREAS_GALPON.includes(a.area) && CRITICOS_SELECCION.every((id) => a.puntajes[id] === 1);
  return {
    pct: pctDe(vals),
    porS: { 1: pctDe(porS[1]), 2: pctDe(porS[2]), 3: pctDe(porS[3]), 4: pctDe(porS[4]) },
    nS: { 1: pesoDeS(1), 2: pesoDeS(2), 3: pesoDeS(3), 4: pesoDeS(4) },
    peso: vals.reduce((t, [, w]) => t + w, 0),
    pesoTotal,
    evaluados: vals.length,
    total: items.length,
    detalle: true,
    reprobada,
  };
}

export const mesDe = (fecha: string) => fecha.slice(0, 7);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function nombreMes(mes: string, largo = false): string {
  const [y = 0, m = 1] = mes.split('-').map(Number);
  return largo ? `${MESES[m - 1]} ${y}` : `${MESES[m - 1]} ${String(y).slice(2)}`;
}

export interface PuntoArea {
  pct: number | null;
  porS: Record<NumS, number | null>;
  /** Ítems puntuados que hay detrás de pct y de cada S: es cuánto pesa el área en los promedios. */
  peso: number;
  pesoS: Record<NumS, number>;
  /** Auditorías que alimentan el valor (el Exterior junta varios sectores). */
  auditorias: Auditoria[];
}
export interface Seguimiento {
  meses: string[];
  /** área → mes → valor del mes. */
  filas: { area: string; tipo: TipoAuditoria; linea: Linea; meses: Record<string, PuntoArea> }[];
  /** mes → promedio de todas las áreas auditadas ese mes (de las dos líneas juntas; para ver cada una, usar porLinea). */
  promedios: Record<string, number | null>;
}

/**
 * Promedio ponderado de [%, peso]. Con peso = ítems puntuados es lo mismo que puntos obtenidos / puntos posibles.
 * Los que no tienen % no cuentan.
 */
export const ponderado = (xs: [number | null, number][]) => {
  const v = xs.filter((x): x is [number, number] => x[0] !== null && x[1] > 0);
  const total = v.reduce((t, [, w]) => t + w, 0);
  return total ? v.reduce((t, [p, w]) => t + p * w, 0) / total : null;
};
/** Peso de una auditoría: sus ítems puntuados; si se cargó solo el %, los de su planilla. */
const pesoDe = (r: ResultadoAuditoria) => r.peso || (r.pct !== null ? r.pesoTotal : 0);
const promedioDe = (filas: Seguimiento['filas'], mes: string) => ponderado(filas.map((f) => [f.meses[mes]?.pct ?? null, f.meses[mes]?.peso ?? 0]));

/**
 * Arma el seguimiento (la hoja "SEGUIMIENTO POR ÁREAS") a partir de las auditorías cargadas:
 * en cada mes entran SOLO las auditorías de ese mes (criterio de Calidad): un área sin auditar queda vacía y no pesa en el
 * promedio. Si un área se auditó más de una vez en el mes vale la última; el Exterior es el promedio de la última de cada
 * sector auditado ese mes. Solo se arman los meses que tienen al menos una auditoría.
 */
export function armarSeguimiento(auditorias: Auditoria[]): Seguimiento {
  const meses = [...new Set(auditorias.map((a) => mesDe(a.fecha)))].sort();
  const ultima = (xs: Auditoria[]) => xs.reduce((m, a) => (a.fecha >= m.fecha ? a : m));
  const filas: Seguimiento['filas'] = [];
  const nombresInt = [...new Set([...AREAS_INTERIOR, ...auditorias.filter((a) => a.tipo === 'interior').map((a) => a.area)])];
  for (const area of nombresInt) {
    const mm: Record<string, PuntoArea> = {};
    for (const mes of meses) {
      const delMes = auditorias.filter((a) => a.tipo === 'interior' && a.area === area && mesDe(a.fecha) === mes);
      if (!delMes.length) continue;
      const u = ultima(delMes);
      const r = calcAuditoria(u);
      mm[mes] = { pct: r.pct, porS: r.porS, peso: pesoDe(r), pesoS: r.nS, auditorias: [u] };
    }
    filas.push({ area, tipo: 'interior', linea: lineaDe('interior', area), meses: mm });
  }
  const mmExt: Record<string, PuntoArea> = {};
  for (const mes of meses) {
    const delMes = auditorias.filter((a) => a.tipo === 'exterior' && mesDe(a.fecha) === mes);
    if (!delMes.length) continue;
    const porSector = [...new Set(delMes.map((a) => a.area))].map((s) => ultima(delMes.filter((a) => a.area === s)));
    const rs = porSector.map(calcAuditoria);
    const deS = (s: NumS) => ponderado(rs.map((r) => [r.porS[s], r.nS[s]]));
    const nDeS = (s: NumS) => rs.reduce((t, r) => t + r.nS[s], 0);
    mmExt[mes] = {
      pct: ponderado(rs.map((r) => [r.pct, pesoDe(r)])),
      porS: { 1: deS(1), 2: deS(2), 3: deS(3), 4: null },
      peso: rs.reduce((t, r) => t + pesoDe(r), 0),
      pesoS: { 1: nDeS(1), 2: nDeS(2), 3: nDeS(3), 4: 0 },
      auditorias: porSector,
    };
  }
  filas.push({ area: AREA_EXTERIOR, tipo: 'exterior', linea: '3s', meses: mmExt });
  const promedios: Record<string, number | null> = {};
  for (const mes of meses) promedios[mes] = promedioDe(filas, mes);
  return { meses, filas: filas.filter((f) => Object.keys(f.meses).length), promedios };
}

/** Una línea del seguimiento: solo sus áreas, con su propio promedio mensual. */
export function porLinea(seg: Seguimiento, linea: Linea): Seguimiento {
  const filas = seg.filas.filter((f) => f.linea === linea);
  // Los meses son los de todo el seguimiento: un mes sin auditorías de esta línea se ve como columna vacía, no desaparece.
  const promedios: Record<string, number | null> = {};
  for (const m of seg.meses) promedios[m] = promedioDe(filas, m);
  return { meses: seg.meses, filas, promedios };
}

/**
 * Objetivo del promedio 5S por mes (%): hasta enero 2027 el 65%, y después sube escalonado (febrero 75%, marzo 85%, de abril en adelante 90%).
 * Está fijo acá porque son pocos tramos; si empiezan a cambiar seguido conviene pasarlo a una tabla en la base.
 */
export const OBJETIVOS_5S: { desde: string; pct: number }[] = [
  { desde: '0000-00', pct: 65 },
  { desde: '2027-02', pct: 75 },
  { desde: '2027-03', pct: 85 },
  { desde: '2027-04', pct: 90 },
];
/** Objetivo fijo vigente en un mes 'YYYY-MM' (se usa solo si Odoo no tiene el objetivo cargado). */
export function objetivo5sDelMes(mes: string): number {
  let pct = OBJETIVOS_5S[0]!.pct;
  for (const o of OBJETIVOS_5S) if (mes >= o.desde) pct = o.pct;
  return pct;
}

/** Filas del bloque "OBJETIVOS ORDEN Y LIMPIEZA" del tablero de Odoo: Línea 3S, Almacén 4S y Producto Terminado 4S. */
export type ClaveObjetivo5s = 'l3s' | 'almacen4s' | 'pt4s';
/** Año ('2026') → clave → 12 objetivos en % (enero..diciembre; null = mes sin objetivo cargado). */
export type Objetivos5s = Record<string, Partial<Record<ClaveObjetivo5s, (number | null)[]>>>;

/** Claves de Odoo de lo que se está midiendo: la Línea 4S promedia Almacén y Producto Terminado. */
export const CLAVES_LINEA: Record<Linea, ClaveObjetivo5s[]> = { '3s': ['l3s'], '4s': ['almacen4s', 'pt4s'] };
export const CLAVES_AREA: Record<string, ClaveObjetivo5s[]> = { 'Almacén': ['almacen4s'], 'Depósito producto terminado': ['pt4s'] };

/**
 * Objetivo de un mes 'YYYY-MM' para esas filas del tablero de Odoo (promedio si son varias). Si Odoo no tiene ese mes cargado
 * cae al objetivo fijo de `objetivo5sDelMes`.
 */
export function objetivo5s(mes: string, claves: ClaveObjetivo5s[], objetivos?: Objetivos5s): number {
  const anio = mes.slice(0, 4);
  const i = Number(mes.slice(5, 7)) - 1;
  const vals = claves.map((c) => objetivos?.[anio]?.[c]?.[i]).filter((v): v is number => v != null);
  return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : objetivo5sDelMes(mes);
}

/** Las tres partes del global 5S: la Línea 3S como una sola y cada área de la Línea 4S que tiene objetivo en Odoo. */
export const PARTES_GLOBAL_5S: { nombre: string; linea: Linea; area?: string; clave: ClaveObjetivo5s }[] = [
  { nombre: 'Línea 3S', linea: '3s', clave: 'l3s' },
  { nombre: 'Almacén', linea: '4s', area: 'Almacén', clave: 'almacen4s' },
  { nombre: 'Depósito producto terminado', linea: '4s', area: 'Depósito producto terminado', clave: 'pt4s' },
];

/**
 * Global 5S de un mes: las tres partes pesan lo mismo (un tercio cada una), en el % y en el objetivo. Una parte sin auditar
 * no entra en ninguno de los dos, para comparar siempre contra lo mismo que se midió.
 */
export function global5s(seg: Seguimiento, mes: string, objetivos?: Objetivos5s) {
  const partes = PARTES_GLOBAL_5S.map((p) => ({
    ...p,
    pct: p.area ? (seg.filas.find((f) => f.area === p.area && f.linea === p.linea)?.meses[mes]?.pct ?? null) : (porLinea(seg, p.linea).promedios[mes] ?? null),
  }));
  const conDato = partes.filter((p) => p.pct !== null);
  const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    pct: conDato.length ? media(conDato.map((p) => p.pct!)) : null,
    objetivo: Math.round(media((conDato.length ? conDato : partes).map((p) => objetivo5s(mes, [p.clave], objetivos))) * 100) / 100,
    incluidas: conDato.map((p) => p.nombre),
    faltan: partes.filter((p) => p.pct === null).map((p) => p.nombre),
  };
}

/** Mismo semáforo que el SGC ISO 9001: rojo hasta 84%, amarillo 85–89%, verde desde 90%. */
export const semaforo = semaforoSgc;
export type { Semaforo };

export function nuevoIdLocal(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `a${Date.now()}${Math.random().toString(16).slice(2)}`;
}

/** % con 2 decimales y coma, como en la planilla: 53,50%. */
export const fmtPct2 = (p: number | null | undefined) =>
  p == null ? '—' : `${p.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
