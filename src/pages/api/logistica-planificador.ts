import type { APIRoute } from 'astro';
import { getPlanificador } from '@/lib/odoo/logistica-planificador';
import { estadoHistorial } from '@/lib/supabase/planificador-cargas';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-planificador — foto de demanda, stock, OP, precios y tarifas para el Planificador de cargas. Solo lectura. Trae precios: exige el área Logística.
export const GET: APIRoute = async ({ locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('logistica')) return jsonResponse({ ok: false, error: 'Sin permiso' }, { status: 403 });
  return handleApiRoute(async () => {
    const [datos, historial] = await Promise.all([getPlanificador(), estadoHistorial()]);
    return { ...datos, historial };
  });
};
