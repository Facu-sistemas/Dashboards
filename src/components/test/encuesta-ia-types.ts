/**
 * Encuesta de uso de IA (Test > Encuesta IA): preguntas, opciones y cálculo del índice.
 * Compartido entre el formulario, los resultados, el PDF y la validación del API.
 */

interface Opcion<T extends string = string> {
  id: T;
  label: string;
}

export const USA_OPCIONES = [
  { id: 'si', label: 'Sí, seguido' },
  { id: 'a_veces', label: 'A veces' },
  { id: 'no', label: 'No la uso' },
] as const satisfies readonly Opcion[];

export const HERRAMIENTAS = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'claude', label: 'Claude' },
  { id: 'copilot', label: 'Microsoft Copilot' },
  { id: 'meta_ai', label: 'Meta AI (WhatsApp)' },
  { id: 'perplexity', label: 'Perplexity' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'grok', label: 'Grok' },
  { id: 'otra', label: 'Otra' },
] as const satisfies readonly Opcion[];

/** `puntos` 0–5: cuánto pesa en el índice. */
export const FRECUENCIAS = [
  { id: 'nunca', label: 'Nunca', puntos: 0 },
  { id: 'mensual', label: 'Alguna vez al mes', puntos: 1 },
  { id: 'semanal', label: '1 o 2 veces por semana', puntos: 2 },
  { id: 'varias_semana', label: 'Varias veces por semana', puntos: 3 },
  { id: 'diaria', label: 'Todos los días', puntos: 4 },
  { id: 'varias_dia', label: 'Varias veces al día', puntos: 5 },
] as const;

/** `minutos`: punto medio del rango, para promediar minutos por día. */
export const TIEMPOS = [
  { id: 'nada', label: 'Nada', puntos: 0, minutos: 0 },
  { id: 'm15', label: 'Menos de 15 min', puntos: 1, minutos: 10 },
  { id: 'm30', label: '15 a 30 min', puntos: 2, minutos: 22 },
  { id: 'h1', label: '30 min a 1 hora', puntos: 3, minutos: 45 },
  { id: 'h2', label: '1 a 2 horas', puntos: 4, minutos: 90 },
  { id: 'h2mas', label: 'Más de 2 horas', puntos: 5, minutos: 150 },
] as const;

export const USOS = [
  { id: 'redactar', label: 'Redactar textos / mails' },
  { id: 'buscar', label: 'Buscar información' },
  { id: 'excel', label: 'Planillas / Excel / fórmulas' },
  { id: 'resumir', label: 'Resumir documentos' },
  { id: 'traducir', label: 'Traducir' },
  { id: 'analizar', label: 'Analizar datos / informes' },
  { id: 'programar', label: 'Programar / automatizar' },
  { id: 'imagenes', label: 'Imágenes / diseño' },
  { id: 'ideas', label: 'Ideas / lluvia de ideas' },
  { id: 'atencion', label: 'Responder clientes / proveedores' },
  { id: 'otro', label: 'Otro' },
] as const satisfies readonly Opcion[];

/** `horas`: punto medio del rango, horas ahorradas por semana. */
export const AHORROS = [
  { id: 'nada', label: 'Nada', horas: 0 },
  { id: 'h1', label: 'Menos de 1 hora', horas: 0.5 },
  { id: 'h3', label: '1 a 3 horas', horas: 2 },
  { id: 'h5', label: '3 a 5 horas', horas: 4 },
  { id: 'h5mas', label: 'Más de 5 horas', horas: 6 },
] as const;

export const PAGOS = [
  { id: 'no', label: 'No, uso la gratis' },
  { id: 'personal', label: 'Sí, la pago yo' },
  { id: 'empresa', label: 'Sí, la paga la empresa' },
] as const satisfies readonly Opcion[];

export const CAPACITACION = [
  { id: 'si', label: 'Sí' },
  { id: 'tal_vez', label: 'Tal vez' },
  { id: 'no', label: 'No' },
] as const satisfies readonly Opcion[];

export const DOMINIOS = [
  { id: 1, label: 'Nulo' },
  { id: 2, label: 'Básico' },
  { id: 3, label: 'Intermedio' },
  { id: 4, label: 'Bueno' },
  { id: 5, label: 'Experto' },
] as const;

type Ids<T extends readonly { id: unknown }[]> = T[number]['id'];

export interface RespuestasIa {
  usa: Ids<typeof USA_OPCIONES>;
  herramientas: Ids<typeof HERRAMIENTAS>[];
  otraHerramienta: string;
  frecuencia: Ids<typeof FRECUENCIAS>;
  tiempo: Ids<typeof TIEMPOS>;
  usos: Ids<typeof USOS>[];
  otroUso: string;
  dominio: Ids<typeof DOMINIOS>;
  ahorro: Ids<typeof AHORROS>;
  pago: Ids<typeof PAGOS>;
  capacitacion: Ids<typeof CAPACITACION>;
  comentarios: string;
}

export interface EncuestaIa {
  empleadoId: number;
  empleadoNombre: string;
  departamento: string | null;
  respuestas: RespuestasIa;
  encuestador: string | null;
  updatedAt: string;
}

export interface EmpleadoOdoo {
  id: number;
  nombre: string;
  departamento: string | null;
}

export interface EncuestaIaDatos {
  /** false si la tabla todavía no existe en Supabase. */
  disponible: boolean;
  encuestas: EncuestaIa[];
  empleados: EmpleadoOdoo[];
}

export const RESPUESTAS_VACIAS: RespuestasIa = {
  usa: 'si',
  herramientas: [],
  otraHerramienta: '',
  frecuencia: 'nunca',
  tiempo: 'nada',
  usos: [],
  otroUso: '',
  dominio: 1,
  ahorro: 'nada',
  pago: 'no',
  capacitacion: 'si',
  comentarios: '',
};

export function labelDe<T extends { id: unknown; label: string }>(lista: readonly T[], id: unknown): string {
  return lista.find((o) => o.id === id)?.label ?? '—';
}

export const minutosDia = (r: RespuestasIa) => TIEMPOS.find((t) => t.id === r.tiempo)?.minutos ?? 0;
export const horasAhorroSemana = (r: RespuestasIa) => AHORROS.find((a) => a.id === r.ahorro)?.horas ?? 0;

export const EXPLICACION_INDICE =
  'Índice de uso de IA (0 a 100) = frecuencia (hasta 40 pts: 8 por escalón, de "Nunca" a "Varias veces al día") + tiempo por día (hasta 30 pts: 6 por escalón, de "Nada" a "Más de 2 horas") + dominio autopercibido (hasta 20 pts: 5 por nivel arriba de "Nulo") + variedad (hasta 10 pts: 1 por cada herramienta o uso marcado).';

/** Índice 0–100. Ver EXPLICACION_INDICE. */
export function indiceUso(r: RespuestasIa): number {
  const frec = FRECUENCIAS.find((f) => f.id === r.frecuencia)?.puntos ?? 0;
  const tiempo = TIEMPOS.find((t) => t.id === r.tiempo)?.puntos ?? 0;
  const variedad = Math.min(10, r.herramientas.length + r.usos.length);
  return Math.round(frec * 8 + tiempo * 6 + (r.dominio - 1) * 5 + variedad);
}

export function nivelIndice(i: number): { label: string; rgb: [number, number, number]; clase: string } {
  if (i >= 60) return { label: 'Alto', rgb: [22, 163, 74], clase: 'text-status-green' };
  if (i >= 30) return { label: 'Medio', rgb: [202, 138, 4], clase: 'text-status-yellow' };
  return { label: 'Bajo', rgb: [220, 38, 38], clase: 'text-status-red' };
}

export interface Conteo {
  label: string;
  cantidad: number;
}

export interface ResumenIa {
  total: number;
  usan: number;
  pctUsan: number;
  indicePromedio: number;
  minutosPromedio: number;
  horasAhorroTotal: number;
  pctCapacitacion: number;
  ranking: { nombre: string; departamento: string | null; indice: number; empleadoId: number }[];
  herramientas: Conteo[];
  frecuencias: Conteo[];
  usos: Conteo[];
  dominios: Conteo[];
  departamentos: { label: string; indice: number; cantidad: number }[];
}

function contar<T extends { id: unknown; label: string }>(lista: readonly T[], valores: unknown[]): Conteo[] {
  return lista.map((o) => ({ label: o.label, cantidad: valores.filter((v) => v === o.id).length }));
}

export function resumir(encuestas: EncuestaIa[]): ResumenIa {
  const total = encuestas.length;
  const rs = encuestas.map((e) => e.respuestas);
  const usan = rs.filter((r) => r.usa !== 'no').length;
  const prom = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

  const porDepto = new Map<string, number[]>();
  for (const e of encuestas) {
    const k = e.departamento ?? 'Sin departamento';
    porDepto.set(k, [...(porDepto.get(k) ?? []), indiceUso(e.respuestas)]);
  }

  return {
    total,
    usan,
    pctUsan: total ? (usan / total) * 100 : 0,
    indicePromedio: prom(rs.map(indiceUso)),
    minutosPromedio: prom(rs.map(minutosDia)),
    horasAhorroTotal: rs.reduce((s, r) => s + horasAhorroSemana(r), 0),
    pctCapacitacion: total ? (rs.filter((r) => r.capacitacion === 'si').length / total) * 100 : 0,
    ranking: encuestas
      .map((e) => ({ nombre: e.empleadoNombre, departamento: e.departamento, indice: indiceUso(e.respuestas), empleadoId: e.empleadoId }))
      .sort((a, b) => b.indice - a.indice || a.nombre.localeCompare(b.nombre)),
    herramientas: contar(HERRAMIENTAS, rs.flatMap((r) => r.herramientas))
      .filter((c) => c.cantidad > 0)
      .sort((a, b) => b.cantidad - a.cantidad),
    frecuencias: contar(FRECUENCIAS, rs.map((r) => r.frecuencia)),
    usos: contar(USOS, rs.flatMap((r) => r.usos))
      .filter((c) => c.cantidad > 0)
      .sort((a, b) => b.cantidad - a.cantidad),
    dominios: contar(DOMINIOS, rs.map((r) => r.dominio)),
    departamentos: [...porDepto.entries()]
      .map(([label, xs]) => ({ label, indice: Math.round(prom(xs)), cantidad: xs.length }))
      .sort((a, b) => b.indice - a.indice),
  };
}
