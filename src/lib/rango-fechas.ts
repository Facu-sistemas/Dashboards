/** Filtro Desde / Hasta de las pestañas: completa la fecha que falte y ordena. Fechas 'YYYY-MM-DD', las dos incluidas. */

/** Antes de esta fecha no hay datos que mirar y la consulta a Odoo se haría enorme. */
const MINIMO = '2025-01-01';

const esFecha = (v: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
const hoyIso = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

export function completarRango(del: string, al: string, hoy = hoyIso()): { del: string; al: string } {
  const acotar = (v: string) => (v < MINIMO ? MINIMO : v > hoy ? hoy : v);
  const hasta = acotar(esFecha(al) ? al : hoy);
  // Sin "Desde": desde el 1 de enero del año de "Hasta".
  const desde = acotar(esFecha(del) ? del : `${hasta.slice(0, 4)}-01-01`);
  return desde <= hasta ? { del: desde, al: hasta } : { del: hasta, al: desde };
}

export function leerRango(params: URLSearchParams): { del: string; al: string } | undefined {
  const del = params.get('del') ?? '';
  const al = params.get('al') ?? '';
  return esFecha(del) || esFecha(al) ? completarRango(del, al) : undefined;
}
