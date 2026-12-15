import type { APIRoute } from 'astro';
import { getMetasClientesActivos } from '@/lib/odoo/clientes-activos-metas';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/cartera-metas — meta mensual de clientes activos por año, del tablero de gestión de Odoo.
export const GET: APIRoute = () => handleApiRoute(getMetasClientesActivos);
