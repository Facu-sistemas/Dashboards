/**
 * Horario de cada empleado. El de planta es de 6:00 a 14:18; quien tiene otro se carga en RRHH > Administración con la fecha desde la que
 * vale (RRHH, 30/12/2026: Gallardo entra a las 5:00 desde el 07/12). La salida sale sola: entrada + 8 h 18 min. Sin imports de servidor.
 */
import { CIERRE_TURNO, ENTRADA_TURNO, type Turno } from './rrhh-horas-extra';

export const TURNO_PLANTA: Turno = { entrada: ENTRADA_TURNO, salida: CIERRE_TURNO };

const JORNADA_MIN = 8 * 60 + 18;

export interface HorarioCargado {
  /** Primer día (ISO) en que vale. */
  desde: string;
  /** "HH:MM". */
  entrada: string;
}

/** Horarios cargados de cada empleado (id de `hr.employee`). Quien no está usa el de planta. */
export type Horarios = ReadonlyMap<number, HorarioCargado[]>;

export function turnoDesdeEntrada(entrada: string): Turno {
  const [h, m] = entrada.split(':').map(Number) as [number, number];
  const fin = h * 60 + m + JORNADA_MIN;
  const p = (n: number) => String(n).padStart(2, '0');
  return { entrada: `${p(h)}:${p(m)}`, salida: `${p(Math.floor(fin / 60))}:${p(fin % 60)}` };
}

/** El turno que le corresponde ese día: el último cargado con `desde` igual o anterior; si no hay, el de planta. */
export function turnoDelDia(cargados: HorarioCargado[] | undefined, fecha: string): Turno {
  let vigente: HorarioCargado | null = null;
  for (const h of cargados ?? []) if (h.desde <= fecha && (!vigente || h.desde > vigente.desde)) vigente = h;
  return vigente ? turnoDesdeEntrada(vigente.entrada) : TURNO_PLANTA;
}

export const ENTRADA_MINIMA = '03:00';
export const ENTRADA_MAXIMA = '15:00';
