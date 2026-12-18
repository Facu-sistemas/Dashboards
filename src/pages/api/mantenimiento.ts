import type { APIRoute } from 'astro';
import { getMantenimiento } from '@/lib/odoo/mantenimiento';
import { handleApiRoute, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/mantenimiento?desde=YYYY-MM-DD&hasta=YYYY-MM-DD  (solo lectura de Odoo)
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const desde = url.searchParams.get('desde') ?? '';
    const hasta = url.searchParams.get('hasta') ?? '';
    if (!ISO.test(desde) || !ISO.test(hasta)) throw new ApiValidationError('Faltan los parámetros desde y hasta (YYYY-MM-DD)');
    if (hasta < desde) throw new ApiValidationError('La fecha "hasta" es anterior a "desde"');
    return getMantenimiento(desde, hasta);
  });
};
