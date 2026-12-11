import type { APIRoute } from 'astro';
import { getRrhhVacaciones } from '@/lib/odoo/rrhh-vacaciones';
import { handleApiRoute } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';

export const prerender = false;

// GET /api/rrhh-vacaciones[?refresh=1]
// refresh=1 ("Sincronizar con Odoo"): descarta el cache corto de lecturas de Odoo para ver al instante una asignación recién cargada.
// Solo lee: no escribe nada en Odoo.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    if (url.searchParams.get('refresh') === '1') {
      invalidateByPrefix('search_read::');
      invalidateByPrefix('read_group::');
      invalidateByPrefix('search_count::');
    }
    return getRrhhVacaciones();
  });
};
