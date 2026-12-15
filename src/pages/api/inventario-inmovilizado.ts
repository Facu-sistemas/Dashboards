import type { APIRoute } from 'astro';
import { handleApiRoute } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { CACHE_PREFIX_INVENTARIO, getInventarioInmovilizado } from '@/lib/odoo/inventario-inmovilizado';

export const prerender = false;

type UsuarioMin = { username: string; rol: string; areasPermitidas: string[] } | undefined;
// Mismo criterio que el tablero Presupuesto MP: confirman equivalencias el perfil de Compras (marly) y el rol dev.
const editarCompras = (u: UsuarioMin) => !!u && u.areasPermitidas.includes('compras') && (u.rol === 'dev' || u.username.trim().toLowerCase() === 'marly');

// GET /api/inventario-inmovilizado[?refresh=1] — foto de escenarios MP con stock, costo y OC en camino de Odoo hoy. Solo lectura.
// Para editores suma las listas para confirmar a qué producto de Odoo corresponde cada insumo sin cruce.
export const GET: APIRoute = async ({ url, locals }) =>
  handleApiRoute(() => {
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_INVENTARIO, 'aviso-quiebre-ocs:', 'search_read::']);
    return getInventarioInmovilizado(editarCompras(locals.usuario));
  });
