import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getProductCostTrend } from '@/lib/odoo/product-cost-trend';
import { handleApiRoute, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const querySchema = z.object({ product_id: z.coerce.number().int().positive() });

// GET /api/product-cost-trend?product_id=123 — costo mensual de un producto (capas de valoración de las MO).
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    return getProductCostTrend(parsed.data.product_id);
  });
};
