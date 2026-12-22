import type { APIRoute } from 'astro';
import { getDemoraAnio } from '@/lib/odoo/logistica-demora-remito';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-demora-remito?year=2026&mes=10 (índice de mes 0-11) — demora de producción a remito: evolutivo del año y detalle por producto del mes.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  const m = url.searchParams.get('mes');
  const mesIdx = m !== null && /^\d+$/.test(m) && Number(m) <= 11 ? Number(m) : Number(hoy.slice(5, 7)) - 1;
  return handleApiRoute(() => getDemoraAnio(year, mesIdx));
};
