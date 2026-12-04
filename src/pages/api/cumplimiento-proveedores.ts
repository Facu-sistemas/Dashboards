import type { APIRoute } from 'astro';
import { CACHE_PREFIX_CUMPLIMIENTO, getCumplimientoProveedores } from '@/lib/odoo/cumplimiento-proveedores';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/cumplimiento-proveedores?desde=2026-06-01&hasta=2026-11-30[&refresh=1]
// refresh=1 (botón "Forzar sincronización") descarta la caché de 10 min de este tab y la de lecturas de Odoo, así esta
// consulta baja todo de nuevo. Se limita a una vez cada 10 s (forzar-sync.ts).
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const d = url.searchParams.get('desde') ?? '';
    const hoy = new Date();
    const porDefecto = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 5, 1)).toISOString().slice(0, 10);
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : porDefecto;
    const h = url.searchParams.get('hasta') ?? '';
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_CUMPLIMIENTO, 'search_read::']);
    return getCumplimientoProveedores(desde, /^\d{4}-\d{2}-\d{2}$/.test(h) ? h : undefined);
  });
};
