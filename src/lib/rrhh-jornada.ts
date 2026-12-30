/**
 * Reglas de la jornada para liquidar (criterios de RRHH del 30/11, doc "Cambios_tablero_30-11"): llegadas tarde sin tolerancia,
 * jornada incompleta y presentismo de SOIVA y Madereros. Sin imports de servidor: lo usan odoo/rrhh-quincena.ts, la Planilla y
 * los tests.
 */
import { CIERRE_TURNO, ENTRADA_TURNO, horaDelDiaHs, type Turno } from './rrhh-horas-extra';

/** Tipo de ausencia de Odoo de las faltas y descuentos sin goce ("diferencia de horas" en la planilla). */
export const TIPO_SIN_GOCE = 'Permisos sin pagar';

const UN_MINUTO_HS = 1 / 60;
/** Tipo de ausencia del banco de horas: no afecta el presentismo, ni total ni parcial (RRHH, 30/11, pregunta 51). */
export const TIPO_BANCO_HORAS = 'Banco de horas';
/** Salida antes de las 14:18 que se tolera sin novedad (RRHH, 30/11, pregunta 52). */
export const TOLERANCIA_SALIDA_TEMPRANO_HS = 2 / 60;
/** Un permiso sin goce que pasa la llegada tarde de ese día en más de esto ya no es "la tardanza cargada": es un permiso intermedio. */
const MARGEN_SIN_GOCE_HS = 5 / 60;

export interface LicenciaParcialDia {
  tipo: string;
  horas: number;
}

export interface DiaEvaluado {
  /** Llegada tarde del día que cuenta (para la columna F y el presentismo): la que no cubre una licencia justificada. */
  tardeHs: number;
  /** Lo que se descuenta de las horas normales además de lo cargado en Odoo (la tardanza que no cubre un permiso sin goce). */
  descontarHs: number;
  /** Jornada incompleta para el presentismo SOIVA (−2 por día), con el motivo; null si la jornada fue completa. */
  incompleta: string | null;
  /** Se fue antes de las 14:18 (más de 2 min) sin licencia ese día: es novedad en Horas y el presentismo queda a revisión. */
  salidaTempranoHs: number;
}

/**
 * Horas que llegó tarde respecto de las 6:00, sin tolerancia, con los segundos truncados día por día (RRHH, 07/12: 06:00:59 = 0 min,
 * 06:14:59 = 14 min). La quincena suma esos minutos enteros. `entrada`: "HH:MM" o datetime UTC de Odoo.
 */
export function llegadaTardeCrudaHs(entrada: string | null | false, desde = ENTRADA_TURNO): number {
  if (!entrada) return 0;
  const h = horaDelDiaHs(entrada) - horaDelDiaHs(desde);
  if (!Number.isFinite(h) || h <= 0) return 0;
  return Math.floor(Math.round(h * 3600) / 60) / 60;
}

/** Horas que se fue antes del cierre del turno (14:18). Sin salida cerrada: 0 (eso es la novedad "sin salida"). */
export function salidaTempranoHs(salida: string | null | false, cierre = CIERRE_TURNO): number {
  if (!salida) return 0;
  const h = horaDelDiaHs(cierre) - horaDelDiaHs(salida);
  return Number.isFinite(h) && h > 0 ? h : 0;
}

/**
 * Un día trabajado (hábil, sin feriado ni licencia de día completo):
 *  - La llegada tarde se cuenta desde las 6:00; si ese día hay una licencia parcial justificada (trámite, banco, enfermedad…), la
 *    cubre hasta sus horas. Un permiso sin goce NO la cubre: suele ser la misma tardanza cargada por RRHH en Odoo.
 *  - Se descuenta de las normales solo lo que no cubre ese permiso sin goce (si ya está cargado, ya se descuenta por Odoo).
 *  - Jornada incompleta: una licencia parcial justificada (salvo banco de horas, que no afecta el presentismo) o un sin goce que
 *    pasa la tardanza (permiso intermedio).
 *  - Salida antes de las 14:18 sin licencia (más de 2 min): no resta sola; se informa para que RRHH la clasifique.
 * `turno`: si la persona tiene otro horario cargado, sus horas reemplazan a las 6:00 y las 14:18.
 */
export function evaluarDia(entrada: string | null | false, salida: string | null | false, parciales: LicenciaParcialDia[], turno: Turno = { entrada: ENTRADA_TURNO, salida: CIERRE_TURNO }): DiaEvaluado {
  const cruda = llegadaTardeCrudaHs(entrada, turno.entrada);
  const justificadas = parciales.filter((p) => p.tipo !== TIPO_SIN_GOCE).reduce((s, p) => s + p.horas, 0);
  const sinGoce = parciales.filter((p) => p.tipo === TIPO_SIN_GOCE).reduce((s, p) => s + p.horas, 0);
  const tardeHs = Math.max(0, cruda - justificadas);
  const resto = tardeHs - sinGoce;
  const descontarHs = resto >= UN_MINUTO_HS ? resto : 0;

  const licenciasQueRestan = parciales.filter((p) => p.tipo !== TIPO_SIN_GOCE && p.tipo !== TIPO_BANCO_HORAS);
  let incompleta: string | null = null;
  if (licenciasQueRestan.length > 0) incompleta = `licencia parcial (${licenciasQueRestan.map((p) => p.tipo).join(', ')})`;
  else if (sinGoce > tardeHs + MARGEN_SIN_GOCE_HS) incompleta = 'permiso sin goce parcial';
  const temprano = parciales.length === 0 ? salidaTempranoHs(salida, turno.salida) : 0;
  return { tardeHs, descontarHs, incompleta, salidaTempranoHs: temprano > TOLERANCIA_SALIDA_TEMPRANO_HS ? temprano : 0 };
}

/** Minutos de llegada tarde sumados en la quincena a partir de los cuales se pierde presentismo (más de 15). */
export const TARDANZA_PRESENTISMO_MIN = 15;

const minutos = (hs: number) => Math.round(hs * 60);

export interface DatosPresentismo {
  /** Llegadas tarde de la quincena (suma de `tardeHs`). */
  tardanzaHs: number;
  /** Días de inasistencia: enfermedad de día completo, falta injustificada (sin goce de día completo). */
  diasInasistencia: number;
  /** Días con jornada incompleta (ver `evaluarDia`). */
  diasIncompletos: number;
}

/** Presentismo SOIVA que se exporta: 20 − 3 por inasistencia − 2 por jornada incompleta − 1 si las tardanzas pasan 15 min. Entero, 0 a 20. */
export function presentismoSoiva(d: DatosPresentismo): { valor: number; nota: string } {
  const tarde = minutos(d.tardanzaHs) > TARDANZA_PRESENTISMO_MIN;
  const valor = Math.max(0, Math.min(20, 20 - 3 * d.diasInasistencia - 2 * d.diasIncompletos - (tarde ? 1 : 0)));
  const partes = [
    d.diasInasistencia > 0 ? `−3 × ${d.diasInasistencia} inasistencia(s)` : null,
    d.diasIncompletos > 0 ? `−2 × ${d.diasIncompletos} jornada(s) incompleta(s)` : null,
    tarde ? `−1 por ${minutos(d.tardanzaHs)} min de llegadas tarde` : null,
  ].filter(Boolean);
  return { valor, nota: partes.length ? `20 ${partes.join(' ')} = ${valor}` : `20 sin descuentos${d.tardanzaHs > 0 ? ` (${minutos(d.tardanzaHs)} min tarde, no pasa 15)` : ''}` };
}

/**
 * Presentismo Madereros: se cobra entero (10 → código 11 = 1) o se pierde (0, no se exporta). Se pierde con más de 15 min de
 * llegadas tarde sumados, cualquier hora de enfermedad, o una falta injustificada / suspensión.
 */
export function presentismoMadera(d: { tardanzaHs: number; enfermedadHs: number; diasInjustificados: number }): { valor: number; nota: string } {
  const motivos = [
    minutos(d.tardanzaHs) > TARDANZA_PRESENTISMO_MIN ? `${minutos(d.tardanzaHs)} min de llegadas tarde` : null,
    d.enfermedadHs > 0 ? `${Math.round(d.enfermedadHs * 100) / 100} hs de enfermedad` : null,
    d.diasInjustificados > 0 ? `${d.diasInjustificados} falta(s) injustificada(s)` : null,
  ].filter(Boolean);
  return motivos.length ? { valor: 0, nota: `Pierde el presentismo: ${motivos.join(', ')}` } : { valor: 10, nota: 'Presentismo completo (código 11 = 1)' };
}
