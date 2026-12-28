import type { APIRoute } from 'astro';
import { getComposicionStock } from '@/lib/odoo/logistica-composicion-stock';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { ApiValidationError, handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-composicion-stock?corte=2026-11-30 — LOG 04: foto del stock de producto terminado a la fecha de corte (por defecto hoy),
// valorizada a costo, con pedido pendiente, espera y despachos de 90 días por producto.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const corte = url.searchParams.get('corte') ?? hoy;
  return handleApiRoute(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(corte) || Number.isNaN(Date.parse(`${corte}T00:00:00Z`))) throw new ApiValidationError('corte debe ser una fecha YYYY-MM-DD');
    return getComposicionStock(corte);
  });
};
