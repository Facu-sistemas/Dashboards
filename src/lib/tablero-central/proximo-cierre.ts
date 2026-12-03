/** Último día de un mes "YYYY-MM" como "YYYY-MM-DD" (28, 29, 30 o 31). */
export function ultimoDiaDe(mes: string): string {
  const y = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  return `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

function mesSiguiente(mes: string): string {
  const y = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** Fecha de la próxima foto automática: el último día del mes en curso, o del siguiente si el mes en curso ya tiene su foto. */
export function proximoCierre(mesActual: string, mesesConFoto: string[]): string {
  return ultimoDiaDe(mesesConFoto.includes(mesActual) ? mesSiguiente(mesActual) : mesActual);
}
