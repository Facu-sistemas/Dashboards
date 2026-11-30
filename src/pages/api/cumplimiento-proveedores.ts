import type { APIRoute } from 'astro';
import { getCumplimientoProveedores } from '@/lib/odoo/cumplimiento-proveedores';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/cumplimiento-proveedores?desde=2026-06-01&hasta=2026-11-30
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const d = url.searchParams.get('desde') ?? '';
    const hoy = new Date();
    const porDefecto = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 5, 1)).toISOString().slice(0, 10);
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : porDefecto;
    const h = url.searchParams.get('hasta') ?? '';
    return getCumplimientoProveedores(desde, /^\d{4}-\d{2}-\d{2}$/.test(h) ? h : undefined);
  });
};
