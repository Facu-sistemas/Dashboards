import type { APIRoute } from 'astro';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/product-cost-sync — "Forzar sincronización" del tab Comercial > Costos: descarta las lecturas de Odoo guardadas en memoria
// (capas de valoración, productos) y las listas propias del tab (novedades, productos con historial), así la próxima lectura va directo a Odoo.
// Limitado a una vez cada 10 s; si cae en ese lapso igual responde ok (la caché ya se descartó hace segundos).
export const GET: APIRoute = async () => {
  return handleApiRoute(async () => {
    const descartada = forzarSincronizacion(['search_read::', 'read_group::', 'search_count::', 'cost-movements:', 'ref:templates-with-cost-history']);
    return { descartada };
  });
};
