import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { getTiemposSillones } from '@/lib/odoo/tiempos-nuevos-sillones';

export const prerender = false;

// GET /api/tiempos-nuevos-sillones — tiempos de los productos intermedios de sillón (Odoo) contra la planilla. Solo lectura.
export const GET: APIRoute = async ({ locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('test')) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(() => getTiemposSillones());
};
