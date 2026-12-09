import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getCncData } from '@/lib/odoo/calidad-cnc';
import { handleApiRoute, ApiValidationError } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';

export const prerender = false;

const querySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'month must be YYYY-MM'),
  forzar: z.literal('1').optional(),
});

// GET /api/calidad-cnc?month=2026-10 — con &forzar=1 vuelve a leer Odoo (notas, facturación, pedidos y la hoja de objetivos)
// sin esperar la caché. Lo puede usar cualquier usuario con sesión; se limita a una vez cada 10 s. Solo lectura.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    }
    if (parsed.data.forzar === '1') forzarSincronizacion(['search_read', 'search_count', 'read_group']);
    return getCncData(parsed.data.month);
  });
};
