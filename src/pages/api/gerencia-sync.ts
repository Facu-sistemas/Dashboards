import type { APIRoute } from 'astro';
import { getObjetivosWriteDate } from '@/lib/odoo/gerencia-objetivos';
import { invalidateByPrefix } from '@/lib/cache';
import { CACHE_PREFIX_FACTURACION_GERENCIA } from '@/lib/odoo/facturacion-gerencia';
import { CACHE_PREFIX_PRECIO_UNITARIO } from '@/lib/odoo/precio-unitario-ventas';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/gerencia-sync?refresh=1 — con refresh=1 descarta el cache de lecturas de Odoo (así la tabla "Equipo de
// gestión" se vuelve a bajar de Odoo) y el cache del calendario laboral (días hábiles/feriados, ver
// business-calendar.ts) antes de leer. Sin refresh, solo informa cuándo se editó por última vez.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    if (url.searchParams.get('refresh') === '1') {
      invalidateByPrefix('search_read::');
      invalidateByPrefix(CACHE_PREFIX_FACTURACION_GERENCIA);
      invalidateByPrefix(CACHE_PREFIX_PRECIO_UNITARIO);
      invalidateByPrefix('ref:calendar:');
    }
    return { writeDate: await getObjetivosWriteDate() };
  });
};
