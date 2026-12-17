import type { APIRoute } from 'astro';
import { getPresupuestoAreas } from '@/lib/odoo/presupuesto-areas';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';

export const prerender = false;

// GET /api/finanzas-presupuestos?year=2026&empresa=frontera[&refresh=1] — Finanzas > Presupuestos: presupuesto y gasto por área y mes.
// Solo dev o quien tenga Finanzas o el Tablero central.
export const GET: APIRoute = async ({ url, locals }) => {
  const u = locals.usuario;
  if (!u || (u.rol !== 'dev' && !u.areasPermitidas.includes('finanzas') && !u.areasPermitidas.includes('tablero-central'))) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  const anioHoy = Number(getArgentinaTodayIso().slice(0, 4));
  const y = url.searchParams.get('year');
  const year = y && /^\d{4}$/.test(y) && Number(y) >= 2026 && Number(y) <= anioHoy + 1 ? Number(y) : anioHoy;
  if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['presupuesto-areas:', 'search_read::']);
  const e = url.searchParams.get('empresa');
  const empresa = e === 'ambas' || e === 'presupuesto' ? e : 'frontera';
  return handleApiRoute(() => getPresupuestoAreas(year, empresa));
};
