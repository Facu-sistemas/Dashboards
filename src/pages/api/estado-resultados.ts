import type { APIRoute } from 'astro';
import { getEstadoResultados } from '@/lib/odoo/estado-resultados';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const puedeVer = (l: App.Locals) => {
  const u = l.usuario;
  return !!u && (u.rol === 'dev' || u.areasPermitidas.includes('gerencia-general'));
};

// GET /api/estado-resultados?periodo=YYYY-MM&modo=mes|acumulado[&refresh=1] — Gerencia General > Estado de resultados.
// Solo el dato real de Odoo (nada de previstos). refresh=1 descarta la caché (una vez cada 10 s, forzar-sync.ts).
export const GET: APIRoute = async ({ url, locals }) => {
  if (!puedeVer(locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['estado-resultados:', 'facturacion-test:', 'search_read::', 'read_group::']);
  return handleApiRoute(() => {
    const periodo = url.searchParams.get('periodo') ?? getArgentinaTodayIso().slice(0, 7);
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(periodo)) throw new ApiValidationError('Período inválido (AAAA-MM)');
    const modo = url.searchParams.get('modo') ?? 'mes';
    if (modo !== 'mes' && modo !== 'acumulado') throw new ApiValidationError('Modo inválido');
    return getEstadoResultados(periodo, modo);
  });
};
