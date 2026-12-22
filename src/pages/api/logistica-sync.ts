import type { APIRoute } from 'astro';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { borrarCachePersistente, PREFIJO_CACHE_PERSISTENTE } from '@/lib/cache-persistente';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-sync?refresh=1 — "Forzar sincronización" de Logística: descarta la caché en memoria de las lecturas de Odoo y de la planilla
// de cargas, y la caché persistente de los meses cerrados (Supabase), para que la próxima lectura recalcule todo desde las fuentes.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    if (url.searchParams.get('refresh') !== '1') return { sincronizado: false };
    const descartada = forzarSincronizacion(['logistica:', PREFIJO_CACHE_PERSISTENTE, 'search_read::', 'ref:calendar:']);
    if (descartada) await borrarCachePersistente();
    return { sincronizado: descartada };
  });
};
