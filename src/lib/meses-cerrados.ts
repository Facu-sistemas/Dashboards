/** Cuántos meses de `anio` ya terminaron al día `hoy` (YYYY-MM-DD). El mes en curso no cuenta. */
export function mesesCerrados(anio: number, hoy: string): number {
  const anioHoy = Number(hoy.slice(0, 4));
  if (anio !== anioHoy) return anio < anioHoy ? 12 : 0;
  return Number(hoy.slice(5, 7)) - 1;
}
