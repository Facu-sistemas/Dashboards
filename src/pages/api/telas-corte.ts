import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getLineasSillones } from '@/lib/odoo/telas-corte';
import { withTtlCache } from '@/lib/cache';
import { handleApiRoute, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const diasSchema = z.coerce.number().int().min(1).max(120);

// GET /api/telas-corte?dias=30 — líneas de venta de sillones (cotizaciones y pedidos confirmados) de los últimos días, de Odoo (solo lectura).
// El cruce con la lista de cortes lo hace la pantalla, porque esa lista se edita en la web.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    const p = diasSchema.safeParse(url.searchParams.get('dias') ?? 30);
    if (!p.success) throw new ApiValidationError('dias: de 1 a 120');
    const lineas = await withTtlCache(`telas-corte:${p.data}`, 60_000, () => getLineasSillones(p.data));
    return { dias: p.data, lineas, leidoEn: new Date().toISOString() };
  });
};
