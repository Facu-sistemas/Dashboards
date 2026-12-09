import type { APIRoute } from 'astro';
import { getFacturacionPesosDetalle } from '@/lib/odoo/facturacion-gerencia';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/facturacion-pesos-detalle?year=YYYY (sin year: el año en curso) — detalle por cliente de la pestaña «Facturación ($)».
export const GET: APIRoute = async ({ url }) => {
  const year = Number(url.searchParams.get('year')) || undefined;
  return handleApiRoute(() => getFacturacionPesosDetalle(year));
};
