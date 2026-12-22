import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { CACHE_PREFIX_PLAN_COMPRAS, getPlanComprasMp } from '@/lib/odoo/plan-compras-mp';

export const prerender = false;

// GET /api/plan-compras-mp[?refresh=1] — plan de ventas/producción (hoja del año de Equipo de gestión) llevado a consumo, política y
// estado del stock de cada insumo (materia prima y reventa), con el stock, costo y OC en camino de Odoo de hoy. Solo lectura.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('comercial')) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  return handleApiRoute(() => {
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_PLAN_COMPRAS, 'base-insumos', 'aviso-quiebre-ocs:', 'search_read::']);
    return getPlanComprasMp();
  });
};
