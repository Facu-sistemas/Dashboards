import type { APIRoute } from 'astro';
import { getLiquidezFinanzas } from '@/lib/odoo/finanzas-liquidez';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { conGuardado } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/finanzas-liquidez?year=2026[&refresh=1] — Finanzas > Liquidez y cumplimiento: precisión del cash flow, financiación
// no planificada, cobertura de liquidez, fondo ocioso, cumplimiento del presupuesto de MP y de plazos acordados.
// refresh=1 (botón "Forzar sincronización") descarta la caché de 10 min de este tab y de Números (lo usa para el 2.6) y la de
// lecturas de Odoo; se limita a una vez cada 10 s (forzar-sync.ts). Solo dev o quien tenga Finanzas o el Tablero central.
export const GET: APIRoute = async ({ url, locals }) => {
  const u = locals.usuario;
  if (!u || (u.rol !== 'dev' && !u.areasPermitidas.includes('finanzas') && !u.areasPermitidas.includes('tablero-central'))) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  const anioHoy = Number(getArgentinaTodayIso().slice(0, 4));
  const y = url.searchParams.get('year');
  const year = y && /^\d{4}$/.test(y) && Number(y) >= 2026 && Number(y) <= anioHoy + 1 ? Number(y) : anioHoy;
  if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['finanzas-liquidez:', 'finanzas-numeros:', 'search_read::', 'read_group::', 'bcra:']);
  const e = url.searchParams.get('empresa');
  const empresa = e === 'frontera' || e === 'presupuesto' ? e : 'ambas';
  return handleApiRoute(() => conGuardado(url, `finanzas-liquidez:${year}:${empresa}`, () => getLiquidezFinanzas(year, empresa)));
};
