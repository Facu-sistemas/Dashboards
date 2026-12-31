import type { APIRoute } from 'astro';
import { getVentasGerencia } from '@/lib/odoo/ventas-gerencia';
import { handleApiRoute } from '@/lib/api-helpers';
import { guardarUltimo } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/ventas-gerencia?year=YYYY (sin year: el año en curso)
export const GET: APIRoute = async ({ url }) => {
  const year = Number(url.searchParams.get('year')) || undefined;
  return handleApiRoute(async () => {
    const r = await getVentasGerencia(year);
    return guardarUltimo(`ventas-gerencia-v2:${r.year}`, r);
  });
};
