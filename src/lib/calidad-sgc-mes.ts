/** Fechas de los cierres mensuales del SGC, siempre en hora de Argentina (UTC-3, sin horario de verano). */

const ARG_OFFSET_MS = 3 * 3600 * 1000;

/** Fecha de hoy en Argentina como "YYYY-MM-DD". */
export function hoyArgentina(ahora = new Date()): string {
  return new Date(ahora.getTime() - ARG_OFFSET_MS).toISOString().slice(0, 10);
}

export function mesDe(fechaIso: string): string {
  return fechaIso.slice(0, 7);
}

export function mesAnterior(mes: string): string {
  const [y, m] = mes.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** ¿Es el último día del mes (en Argentina)? */
export function esUltimoDiaDelMes(fechaIso: string): boolean {
  const d = new Date(`${fechaIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.getUTCDate() === 1;
}
