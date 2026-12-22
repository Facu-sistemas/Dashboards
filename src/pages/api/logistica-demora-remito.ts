import type { APIRoute } from 'astro';
import { getDemoraAnio } from '@/lib/odoo/logistica-demora-remito';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-demora-remito?year=2026&desde=9&hasta=11 (índices de mes 0-11) — demora de producción a remito por unidad: evolutivo del año
// y, para los meses del período pedido, el detalle por producto con las líneas de auditoría.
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
  return handleApiRoute(() => getDemoraAnio(year, desde, hasta));
};
