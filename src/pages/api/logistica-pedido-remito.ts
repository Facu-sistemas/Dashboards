import type { APIRoute } from 'astro';
import { getPedidoRemitoAnio } from '@/lib/odoo/logistica-pedido-remito';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-pedido-remito?year=2026 — días de pedido a remito por mes y producto.
export const GET: APIRoute = async ({ url }) => {
  const y = url.searchParams.get('year') ?? '';
  return handleApiRoute(() => getPedidoRemitoAnio(/^\d{4}$/.test(y) ? Number(y) : Number(getArgentinaTodayIso().slice(0, 4))));
};
