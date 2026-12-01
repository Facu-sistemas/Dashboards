import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { getAlertasPlanificacion } from '@/lib/odoo/alertas-planificacion';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';

export const prerender = false;

// GET /api/alertas-planificacion — insumos con consumo escondido (área Compras) y piezas sin orden (área Producción).
// Cada usuario recibe solo lo de las áreas que tiene. ?resumen=1 devuelve solo los conteos (para los círculos del menú).
// ?forzar=1 vuelve a leer Odoo sin esperar la caché. Solo lectura.
export const GET: APIRoute = async ({ locals, url }) => {
  const u = locals.usuario;
  const verInsumos = !!u && u.areasPermitidas.includes('compras');
  const verPiezas = !!u && u.areasPermitidas.includes('manufactura');
  if (!verInsumos && !verPiezas) return jsonResponse({ ok: false, error: 'Sin permiso' }, { status: 403 });
  return handleApiRoute(async () => {
    if (url.searchParams.get('forzar') === '1') forzarSincronizacion(['alertas-planificacion', 'search_read']);
    const a = await getAlertasPlanificacion();
    if (url.searchParams.get('resumen') === '1') {
      return { insumos: verInsumos ? a.insumos.length : null, piezas: verPiezas ? a.piezas.length : null };
    }
    return { insumos: verInsumos ? a.insumos : null, piezas: verPiezas ? a.piezas : null, leidoEn: a.leidoEn };
  });
};
