import type { APIRoute } from 'astro';
import { getPrecioUnitarioVentas } from '@/lib/odoo/precio-unitario-ventas';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/precio-unitario-ventas?year=YYYY (sin year: el año en curso)
export const GET: APIRoute = async ({ url }) => {
  const year = Number(url.searchParams.get('year')) || undefined;
  return handleApiRoute(() => getPrecioUnitarioVentas(year));
};
