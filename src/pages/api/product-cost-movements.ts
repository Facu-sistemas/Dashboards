import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getCostMovements } from '@/lib/odoo/product-cost-trend';
import { handleApiRoute, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const querySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() });

// GET /api/product-cost-movements[?month=2026-10] — productos fabricados en el mes elegido (o este mes y el anterior), con la variación de costo contra la fabricación previa.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    return getCostMovements(parsed.data.month);
  });
};
