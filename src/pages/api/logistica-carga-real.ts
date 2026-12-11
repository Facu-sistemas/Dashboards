import type { APIRoute } from 'astro';
import { getCargaRealMes } from '@/lib/odoo/logistica-carga-real';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-carga-real?mes=YYYY-MM (sin mes: el mes en curso)
export const GET: APIRoute = async ({ url }) => {
  const mes = url.searchParams.get('mes');
  return handleApiRoute(() => getCargaRealMes(mes && /^\d{4}-\d{2}$/.test(mes) ? mes : getArgentinaTodayIso().slice(0, 7)));
};
