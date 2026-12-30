import type { APIRoute } from 'astro';
import { esClavePeriodo, getEstadoResultados, getSerieEr } from '@/lib/odoo/estado-resultados';
import { getObjetivosRentabilidadSeguro } from '@/lib/odoo/objetivos-rentabilidad';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { guardarUltimo } from '@/lib/gerencia-cache';

export const prerender = false;

const puedeVer = (l: App.Locals) => {
  const u = l.usuario;
  return !!u && (u.rol === 'dev' || u.areasPermitidas.includes('gerencia-general'));
};

// GET /api/estado-resultados?anio=AAAA&periodo=M0..M11|Q1..Q4|ACU[&refresh=1] — Gerencia General > Estado de resultados.
// GET /api/estado-resultados?anio=AAAA&serie=1 — resumen mes por mes del año (cabecera) y los objetivos de rentabilidad de Odoo.
// Solo el dato real de Odoo (nada de previstos). refresh=1 descarta la caché (una vez cada 10 s, forzar-sync.ts).
export const GET: APIRoute = async ({ url, locals }) => {
  if (!puedeVer(locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['estado-resultados:', 'er-cierre:', 'facturacion-test:', 'search_read::', 'read_group::']);
  return handleApiRoute(async () => {
    const anio = Number(url.searchParams.get('anio'));
    if (!Number.isInteger(anio) || anio < 2024 || anio > 2100) throw new ApiValidationError('Año inválido');
    if (url.searchParams.get('serie') === '1') {
      const [serie, objetivos] = await Promise.all([getSerieEr(anio), getObjetivosRentabilidadSeguro(anio)]);
      return guardarUltimo(`er-serie:${anio}`, { ...serie, objetivos });
    }
    const periodo = url.searchParams.get('periodo') ?? 'ACU';
    if (!esClavePeriodo(periodo)) throw new ApiValidationError('Período inválido');
    return guardarUltimo(`er:${anio}:${periodo}`, await getEstadoResultados(anio, periodo));
  });
};
