import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { getTiemposNuevos } from '@/lib/odoo/tiempos-nuevos';

export const prerender = false;

// GET /api/tiempos-nuevos — tiempo de la lista de materiales y unidad equivalente de Odoo, contrastados con la planilla de Mejora Continua. Solo lectura.
export const GET: APIRoute = async ({ locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('test')) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(() => getTiemposNuevos());
};
