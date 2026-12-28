import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { CACHE_PREFIX_COMPRAS_RESUMEN, getComprasResumen } from '@/lib/odoo/compras-resumen';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { CACHE_PREFIX_PLAN_COMPRAS } from '@/lib/odoo/plan-compras-mp';

export const prerender = false;

// GET /api/compras-resumen?mes=AAAA-MM[&refresh=1] — presupuesto de compras contra lo recibido, por categoría. Solo lectura.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('compras')) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_COMPRAS_RESUMEN, CACHE_PREFIX_PLAN_COMPRAS, 'base-insumos', 'aviso-quiebre-ocs:', 'search_read::']);
    return getComprasResumen(url.searchParams.get('mes') ?? undefined);
  });
};
