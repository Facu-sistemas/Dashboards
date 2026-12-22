/**
 * Planta > Mantenimiento: cálculos sobre las solicitudes de mantenimiento de Odoo (`maintenance.request`).
 *
 * Criterio acordado con mantenimiento (18/12/2026):
 *  - Horas de parada = horas corridas entre "Fecha y Hora de detección del problema" y "Fecha y Hora de reparación".
 *    En Odoo las calcula la automatización 73 y quedan en el campo `duration`.
 *  - Horas de trabajo del técnico = horas corridas entre "Fecha y Hora de intervención" y "Fecha y Hora de reparación".
 *  - El técnico es el "Equipo de mantenimiento" de la solicitud (en Odoo cada equipo es una persona).
 */

export type TipoMant = 'preventivo' | 'correctivo';

export interface ParadaMant {
  id: number;
  nombre: string;
  tipo: TipoMant;
  /** "Falla" / "Rotura" (solo correctivos); vacío si no se cargó. */
  tipoProblema: string;
  /** id de la máquina en `maintenance.equipment` (0 si la solicitud no tiene equipo). */
  equipoId: number;
  equipo: string;
  /** Código interno de la máquina (COM-001, COS-022…); vacío si no tiene. */
  codigo: string;
  tecnico: string;
  /** Empleado de la solicitud: quien reportó / opera la máquina. */
  reportadoPor: string;
  etapa: string;
  /** Fechas en UTC tal como las guarda Odoo ("YYYY-MM-DD HH:MM:SS"), o null. */
  deteccion: string | null;
  intervencion: string | null;
  reparacion: string | null;
  finalizado: string | null;
  /** Día de la detección en hora argentina (YYYY-MM-DD): es la fecha que usa el filtro de período. */
  fecha: string;
  /** Campo `duration` de Odoo (detección → reparación). */
  horasParada: number;
  /** Intervención → reparación; null si falta alguna de las dos o no cierran. */
  horasTrabajo: number | null;
  alertas: string[];
}

/** Umbral a partir del cual una parada se marca para revisar las fechas (3 días corridos). */
export const HORAS_SOSPECHOSAS = 72;

const ms = (utc: string) => Date.parse(utc.replace(' ', 'T') + 'Z');

/** Horas corridas entre dos fechas UTC de Odoo, redondeadas a 2 decimales; null si falta alguna o la segunda es anterior. */
export function horasEntre(desde: string | null, hasta: string | null): number | null {
  if (!desde || !hasta) return null;
  const d = ms(hasta) - ms(desde);
  if (!Number.isFinite(d) || d < 0) return null;
  return Math.round(d / 36_000) / 100;
}

/** Día en hora argentina (UTC−3, sin horario de verano) de una fecha UTC de Odoo. */
export function fechaArgentina(utc: string): string {
  return new Date(ms(utc) - 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Avisos de fechas incoherentes o faltantes, para que mantenimiento las corrija en Odoo. */
export function alertasDe(p: Pick<ParadaMant, 'deteccion' | 'intervencion' | 'reparacion' | 'finalizado' | 'horasParada'>): string[] {
  const a: string[] = [];
  if (!p.reparacion) a.push('Sin fecha de reparación: todavía no suma horas de parada');
  else {
    if (p.deteccion && ms(p.reparacion) < ms(p.deteccion)) a.push('La reparación es anterior a la detección');
    if (p.intervencion && ms(p.intervencion) > ms(p.reparacion)) a.push('La intervención es posterior a la reparación');
    if (p.finalizado && ms(p.finalizado) < ms(p.reparacion)) a.push('El finalizado es anterior a la reparación');
  }
  if (p.horasParada > HORAS_SOSPECHOSAS) a.push(`Más de ${HORAS_SOSPECHOSAS} hs de parada: revisar si la reparación se cargó tarde`);
  return a;
}

export interface ResumenMant {
  paradas: number;
  horas: number;
  preventivo: { paradas: number; horas: number };
  correctivo: { paradas: number; horas: number };
  horasTrabajo: number;
  conAlertas: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function resumir(paradas: ParadaMant[]): ResumenMant {
  const prev = paradas.filter((p) => p.tipo === 'preventivo');
  const corr = paradas.filter((p) => p.tipo === 'correctivo');
  const suma = (xs: ParadaMant[]) => r2(xs.reduce((s, p) => s + p.horasParada, 0));
  return {
    paradas: paradas.length,
    horas: suma(paradas),
    preventivo: { paradas: prev.length, horas: suma(prev) },
    correctivo: { paradas: corr.length, horas: suma(corr) },
    horasTrabajo: r2(paradas.reduce((s, p) => s + (p.horasTrabajo ?? 0), 0)),
    conAlertas: paradas.filter((p) => p.alertas.length > 0).length,
  };
}

export interface FilaGrupo {
  clave: string;
  /** Código de la máquina (solo en el agrupado por máquina). */
  codigo: string;
  paradas: number;
  horasPreventivo: number;
  horasCorrectivo: number;
  horas: number;
  horasTrabajo: number;
  /** Solicitudes con horas de trabajo calculables (para el promedio). */
  conTrabajo: number;
}

/** Agrupa por máquina o por técnico, ordenado por horas de parada (mayor primero). */
export function agrupar(paradas: ParadaMant[], por: 'equipo' | 'tecnico'): FilaGrupo[] {
  const m = new Map<string, FilaGrupo>();
  for (const p of paradas) {
    const clave = (por === 'equipo' ? p.equipo : p.tecnico) || 'Sin asignar';
    const f = m.get(clave) ?? { clave, codigo: por === 'equipo' ? p.codigo : '', paradas: 0, horasPreventivo: 0, horasCorrectivo: 0, horas: 0, horasTrabajo: 0, conTrabajo: 0 };
    f.paradas += 1;
    if (p.tipo === 'preventivo') f.horasPreventivo += p.horasParada;
    else f.horasCorrectivo += p.horasParada;
    f.horas += p.horasParada;
    if (p.horasTrabajo !== null) {
      f.horasTrabajo += p.horasTrabajo;
      f.conTrabajo += 1;
    }
    m.set(clave, f);
  }
  return [...m.values()]
    .map((f) => ({ ...f, horasPreventivo: r2(f.horasPreventivo), horasCorrectivo: r2(f.horasCorrectivo), horas: r2(f.horas), horasTrabajo: r2(f.horasTrabajo) }))
    .sort((a, b) => b.horas - a.horas || a.clave.localeCompare(b.clave, 'es'));
}

/** Jornada por defecto (horas disponibles por día hábil de cada máquina). */
export const JORNADA_POR_DEFECTO = 8;

/** Cuenta los días hábiles entre dos fechas ISO (inclusive) según un predicado de calendario. */
export function contarDiasHabiles(desde: string, hasta: string, esHabil: (iso: string) => boolean): number {
  let n = 0;
  const fin = Date.parse(`${hasta}T00:00:00Z`);
  for (let t = Date.parse(`${desde}T00:00:00Z`); t <= fin; t += 86_400_000) {
    if (esHabil(new Date(t).toISOString().slice(0, 10))) n += 1;
  }
  return n;
}

export interface FilaCritica {
  equipoId: number;
  nombre: string;
  codigo: string;
  sector: string;
  paradas: number;
  horasParada: number;
  horasDisponibles: number;
  /** 100 % − parada / disponible, entre 0 y 100. */
  disponibilidad: number;
}

export interface IndicadorCriticas {
  maquinas: number;
  horasParada: number;
  horasDisponibles: number;
  /** Horas de parada ÷ horas disponibles (0–100). null si no hay máquinas críticas o horas disponibles. */
  pctParada: number | null;
  filas: FilaCritica[];
}

export interface MaquinaCritica {
  equipoId: number;
  nombre: string;
  codigo: string;
  sector: string;
}

/**
 * Indicador de gerencia: horas de parada de las máquinas críticas ÷ (cantidad de críticas × días hábiles × jornada).
 * Las filas salen ordenadas de menor a mayor disponibilidad (la peor primero).
 */
export function indicadorCriticas(paradas: ParadaMant[], criticas: MaquinaCritica[], diasHabiles: number, jornada: number): IndicadorCriticas {
  const disponiblesPorMaquina = Math.max(0, diasHabiles) * Math.max(0, jornada);
  const filas: FilaCritica[] = criticas.map((c) => {
    const propias = paradas.filter((p) => p.equipoId === c.equipoId);
    const horasParada = r2(propias.reduce((s, p) => s + p.horasParada, 0));
    const disponibilidad = disponiblesPorMaquina > 0 ? Math.min(100, Math.max(0, r2(100 - (horasParada / disponiblesPorMaquina) * 100))) : 0;
    return { ...c, paradas: propias.length, horasParada, horasDisponibles: disponiblesPorMaquina, disponibilidad };
  });
  filas.sort((a, b) => a.disponibilidad - b.disponibilidad || b.horasParada - a.horasParada || a.nombre.localeCompare(b.nombre, 'es'));
  const horasParada = r2(filas.reduce((s, f) => s + f.horasParada, 0));
  const horasDisponibles = r2(disponiblesPorMaquina * criticas.length);
  return {
    maquinas: criticas.length,
    horasParada,
    horasDisponibles,
    pctParada: horasDisponibles > 0 ? r2((horasParada / horasDisponibles) * 100) : null,
    filas,
  };
}

export interface FilaMotivo {
  motivo: string;
  paradas: number;
  horas: number;
}

/** Agrupa por `x_studio_tipo_problema` (Falla, Rotura…); lo que no lo tiene cargado va a "Sin motivo cargado". */
export function agruparMotivos(paradas: ParadaMant[]): FilaMotivo[] {
  const m = new Map<string, FilaMotivo>();
  for (const p of paradas) {
    const motivo = p.tipoProblema || 'Sin motivo cargado';
    const f = m.get(motivo) ?? { motivo, paradas: 0, horas: 0 };
    f.paradas += 1;
    f.horas += p.horasParada;
    m.set(motivo, f);
  }
  return [...m.values()].map((f) => ({ ...f, horas: r2(f.horas) })).sort((a, b) => b.horas - a.horas || a.motivo.localeCompare(b.motivo, 'es'));
}
