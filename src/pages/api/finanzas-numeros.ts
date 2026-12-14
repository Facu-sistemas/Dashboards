import type { APIRoute } from 'astro';
import { getNumerosFinanzas } from '@/lib/odoo/finanzas-numeros';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/finanzas-numeros?year=2026 — objetivos del área Finanzas (costo financiero, venta de valores vs BADLAR, costo de financiar a los clientes, dólar a 60 días). Solo dev o quien tenga Finanzas o el Tablero central.
export const GET: APIRoute = async ({ url, locals }) => {
  const u = locals.usuario;
  if (!u || (u.rol !== 'dev' && !u.areasPermitidas.includes('finanzas') && !u.areasPermitidas.includes('tablero-central'))) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  const anioHoy = Number(getArgentinaTodayIso().slice(0, 4));
  const y = url.searchParams.get('year');
  const year = y && /^\d{4}$/.test(y) && Number(y) >= 2026 && Number(y) <= anioHoy + 1 ? Number(y) : anioHoy;
  return handleApiRoute(() => getNumerosFinanzas(year));
};
