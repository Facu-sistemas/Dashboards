import type { APIRoute } from 'astro';
import { getNumerosFinanzas } from '@/lib/odoo/finanzas-numeros';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { conGuardado } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/finanzas-numeros?year=2026[&refresh=1] — refresh=1 (botón "Forzar sincronización") descarta la caché de 10 min del tab
// y la de lecturas de Odoo y del BCRA; se limita a una vez cada 10 s (forzar-sync.ts).
// Devuelve los objetivos del área Finanzas (costo financiero, venta de valores vs BADLAR, costo de financiar a los clientes, dólar a 60 días). Solo dev o quien tenga Finanzas o el Tablero central.
export const GET: APIRoute = async ({ url, locals }) => {
  const u = locals.usuario;
  if (!u || (u.rol !== 'dev' && !u.areasPermitidas.includes('finanzas') && !u.areasPermitidas.includes('tablero-central'))) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  const anioHoy = Number(getArgentinaTodayIso().slice(0, 4));
  const y = url.searchParams.get('year');
  const year = y && /^\d{4}$/.test(y) && Number(y) >= 2026 && Number(y) <= anioHoy + 1 ? Number(y) : anioHoy;
  if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['finanzas-numeros:', 'search_read::', 'read_group::', 'bcra:']);
  const e = url.searchParams.get('empresa');
  const empresa = e === 'frontera' || e === 'presupuesto' ? e : 'ambas';
  return handleApiRoute(() => conGuardado(url, `finanzas-numeros:${year}:${empresa}`, () => getNumerosFinanzas(year, empresa)));
};
