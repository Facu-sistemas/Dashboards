import type { APIRoute } from 'astro';
import { getUsoBaseDatos } from '@/lib/supabase/uso-base-datos';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/uso-base-datos — tamaño de la base de Supabase vs. límite del plan.
export const GET: APIRoute = async (context) => {
  if (!context.locals.usuario?.areasPermitidas.includes('test')) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  return handleApiRoute(() => getUsoBaseDatos());
};
