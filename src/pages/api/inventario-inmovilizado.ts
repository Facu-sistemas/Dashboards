import type { APIRoute } from 'astro';
import { handleApiRoute } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { editarCompras } from '@/lib/compras-editores';
import { CACHE_PREFIX_INVENTARIO, getInventarioInmovilizado } from '@/lib/odoo/inventario-inmovilizado';

export const prerender = false;

// GET /api/inventario-inmovilizado[?refresh=1] — foto de escenarios MP con stock, costo y OC en camino de Odoo hoy. Solo lectura.
// Suma el stock y valor de Reventa (sin política).
export const GET: APIRoute = async ({ url, locals }) =>
  handleApiRoute(() => {
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_INVENTARIO, 'aviso-quiebre-ocs:', 'search_read::']);
    return getInventarioInmovilizado(editarCompras(locals.usuario));
  });
