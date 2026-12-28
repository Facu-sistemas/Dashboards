import type { APIRoute } from 'astro';
import { getAuditoriaDespacho, getDemoraDespachoAnio } from '@/lib/odoo/logistica-demora-despacho';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-demora-despacho?year=2026&desde=9&hasta=11 (índices de mes 0-11) — LOG 05, demora logística de despacho por unidad:
// registros por producto, zona y día de los meses del período y por producto y zona de los demás meses del año.
// Con &auditoria=1 devuelve las líneas (porciones de remito con su inicio y sus días) de los meses del período, para el detalle y la exportación.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  const idx = (k: string, def: number) => {
    const v = url.searchParams.get(k);
    return v !== null && /^\d+$/.test(v) && Number(v) <= 11 ? Number(v) : def;
  };
  const actual = Number(hoy.slice(5, 7)) - 1;
  const desde = idx('desde', idx('mes', actual));
  const hasta = Math.max(desde, idx('hasta', desde));
  if (url.searchParams.get('auditoria') === '1') return handleApiRoute(() => getAuditoriaDespacho(year, desde, hasta));
  return handleApiRoute(() => getDemoraDespachoAnio(year, desde, hasta));
};
