import type { APIRoute } from 'astro';
import { CACHE_PREFIX_COMPRAS_URGENTES, getComprasUrgentes } from '@/lib/odoo/compras-urgentes';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/compras-urgentes?desde=2026-06-01&hasta=2026-12-11[&refresh=1] — órdenes de compra marcadas como urgentes, con su motivo. Solo lectura.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const ok = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
    const hoy = new Date();
    const hasta = ok(url.searchParams.get('hasta')) ?? hoy.toISOString().slice(0, 10);
    const desde = ok(url.searchParams.get('desde')) ?? new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 2, 1)).toISOString().slice(0, 10);
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_COMPRAS_URGENTES, 'search_read::']);
    return getComprasUrgentes(desde, hasta);
  });
};
