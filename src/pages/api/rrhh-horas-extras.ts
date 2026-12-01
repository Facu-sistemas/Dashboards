import type { APIRoute } from 'astro';
import { getRrhhHorasExtras } from '@/lib/odoo/rrhh-horas-extras';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { puedeAdministrarRrhh } from '@/lib/rrhh-permisos';

export const prerender = false;

// GET /api/rrhh-horas-extras?desde=YYYY-MM-DD&hasta=YYYY-MM-DD[&refresh=1]
// RRHH > Horas extras. refresh=1 ("Sincronizar con Odoo") descarta el cache corto de lecturas de Odoo. Solo lee Odoo.
// Solo dev y la cuenta rrhh (la pestaña tiene acceso 'admin-rrhh'): se controla acá también para que no se lea por URL.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!puedeAdministrarRrhh(locals.usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(() => {
    const desde = url.searchParams.get('desde');
    const hasta = url.searchParams.get('hasta');
    if (!desde || !hasta) throw new ApiValidationError('Faltan los parámetros desde y hasta');
    if (url.searchParams.get('refresh') === '1') {
      invalidateByPrefix('search_read::');
      invalidateByPrefix('read_group::');
      invalidateByPrefix('search_count::');
    }
    return getRrhhHorasExtras(desde, hasta);
  });
};
