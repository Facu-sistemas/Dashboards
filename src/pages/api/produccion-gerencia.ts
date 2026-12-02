import type { APIRoute } from 'astro';
import { getProduccionGerencia } from '@/lib/odoo/produccion-gerencia';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/produccion-gerencia?year=YYYY (sin year: el año en curso)
export const GET: APIRoute = async ({ url }) => {
  const year = Number(url.searchParams.get('year')) || undefined;
  return handleApiRoute(() => getProduccionGerencia(year));
};
