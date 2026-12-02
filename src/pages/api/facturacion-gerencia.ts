import type { APIRoute } from 'astro';
import { getFacturacionGerencia } from '@/lib/odoo/facturacion-gerencia';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/facturacion-gerencia?year=YYYY (sin year: el año en curso)
export const GET: APIRoute = async ({ url }) => {
  const year = Number(url.searchParams.get('year')) || undefined;
  return handleApiRoute(() => getFacturacionGerencia(year));
};
