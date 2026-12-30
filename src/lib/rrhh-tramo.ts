/**
 * Tramo (desde / hasta) de una ausencia por horas: el que se propone según lo que fichó la persona y el que se guarda en los campos
 * "Desde" y "Para" de Odoo. Sin imports de servidor: lo usan la pantalla de Horas, el endpoint y los tests.
 */
import { CIERRE_TURNO, ENTRADA_TURNO, type Turno } from './rrhh-horas-extra';

export interface Tramo {
  /** "HH:MM". */
  desde: string;
  hasta: string;
}

const aMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const p = (n: number) => String(n).padStart(2, '0');
const aHora = (min: number) => `${p(Math.floor(min / 60))}:${p(min % 60)}`;

/** Minutos del tramo; negativo o 0 si está al revés, NaN si falta una de las dos horas. */
export function minutosTramo(t: Tramo): number {
  return t.desde && t.hasta ? aMin(t.hasta) - aMin(t.desde) : NaN;
}

/** Tramo de `horas` que arranca en `desde`. Si se pasa del cierre del turno, se corre para atrás y termina en el cierre. */
export function tramoConHoras(desde: string, horas: number, turno: Turno): Tramo {
  const dur = Math.round(horas * 60);
  const inicio = Math.max(0, Math.min(aMin(desde), aMin(turno.salida) - dur));
  return { desde: aHora(inicio), hasta: aHora(inicio + dur) };
}

/**
 * Tramo que se propone para las horas que faltan: si lo que más pesa es que llegó tarde, desde el inicio de su turno; si se fue antes,
 * desde que se fue. Las horas son siempre las de la novedad. Si pasaron las dos cosas, van juntas en un solo tramo (Odoo guarda uno solo).
 */
export function tramoSugerido(r: { entrada: string | null; salida: string | null; turno: Turno }, horas: number): Tramo {
  const tarde = r.entrada ? aMin(r.entrada) - aMin(r.turno.entrada) : 0;
  const temprano = r.salida ? aMin(r.turno.salida) - aMin(r.salida) : 0;
  return tramoConHoras(temprano > 0 && temprano > tarde ? r.salida! : r.turno.entrada, horas, r.turno);
}

/**
 * El tramo tal como se puede guardar en Odoo. Odoo cuenta las horas contra su calendario (06:00 a 14:18): lo que cae afuera vale 0. A quien
 * tiene otro horario (por ejemplo 05:00) se le corre el tramo hasta que entre, con la misma duración, para no perder horas.
 */
export function tramoParaOdoo(t: Tramo): Tramo & { corrido: boolean } {
  const dur = minutosTramo(t);
  const inicio = Math.max(aMin(ENTRADA_TURNO), Math.min(aMin(t.desde), aMin(CIERRE_TURNO) - dur));
  return { desde: aHora(inicio), hasta: aHora(inicio + dur), corrido: inicio !== aMin(t.desde) };
}

/** Hora argentina de un día a datetime UTC de Odoo (UTC-3). Vale para horas de la jornada, que no cruzan la medianoche. */
export function utcOdoo(fecha: string, hhmm: string): string {
  return `${fecha} ${aHora(aMin(hhmm) + 180)}:00`;
}
