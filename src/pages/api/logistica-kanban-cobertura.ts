import type { APIRoute } from 'astro';
import { getCoberturaKanban } from '@/lib/odoo/logistica-kanban-cobertura';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { ApiValidationError, handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-kanban-cobertura?corte=2026-11-30 — demanda de 90 días por producto de Colchones, cobertura del Kanban y exclusivos.
export const GET: APIRoute = async ({ url }) => {
  const corte = url.searchParams.get('corte') ?? getArgentinaTodayIso();
  return handleApiRoute(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(corte) || Number.isNaN(Date.parse(`${corte}T00:00:00Z`))) throw new ApiValidationError('corte debe ser una fecha YYYY-MM-DD');
    return getCoberturaKanban(corte);
  });
};
