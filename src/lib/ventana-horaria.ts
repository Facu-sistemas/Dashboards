import { tipoDia } from './rrhh-horas-extras-reglas';

/**
 * Ventana de horas que cuentan para la productividad: de 6:00 a 18:00 (pedido de Facu/RRHH). Lo fichado antes de las 6 o
 * después de las 18 no suma, salvo que sean horas extras. Hoy se toman como extras los sábados, domingos y feriados (todo
 * lo trabajado ahí es extra, no se recorta). Las extras de un día hábil fuera de la franja NO se distinguen: se recortan.
 */
export const VENTANA_DESDE_SEG = 6 * 3600;
export const VENTANA_HASTA_SEG = 18 * 3600;

/** Horas dentro de la ventana. `entradaSeg`/`salidaSeg` son segundos desde la medianoche argentina del mismo día. */
export function horasEnVentana(fecha: string, entradaSeg: number, salidaSeg: number, feriados: ReadonlySet<string> = new Set()): number {
  if (salidaSeg <= entradaSeg) return 0;
  if (tipoDia(fecha, feriados) !== 'habil') return (salidaSeg - entradaSeg) / 3600;
  const desde = Math.max(entradaSeg, VENTANA_DESDE_SEG);
  const hasta = Math.min(salidaSeg, VENTANA_HASTA_SEG);
  return hasta > desde ? (hasta - desde) / 3600 : 0;
}
