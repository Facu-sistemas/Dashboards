import type { APIRoute } from 'astro';
import { getCargaEvolutivo } from '@/lib/odoo/logistica-carga';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-carga-evolutivo?year=2026 — m³ cargados mes a mes y día por día.
export const GET: APIRoute = async ({ url }) => {
  const q = url.searchParams.get('year') ?? '';
  const year = /^\d{4}$/.test(q) ? Number(q) : Number(getArgentinaTodayIso().slice(0, 4));
  return handleApiRoute(() => getCargaEvolutivo(year));
};
