import type { APIRoute } from 'astro';
import { currentYear, getAjustesInventario } from '@/lib/odoo/ajustes-inventario';
import { ApiValidationError, handleApiRoute } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { conGuardado } from '@/lib/gerencia-cache';
import { CATEGORIAS_PRODUCTO_FINAL_AJUSTES } from '@/lib/odoo/ajustes-inventario-defaults';

export const prerender = false;

// GET /api/ajustes-inventario?year=2026[&categoria=A&categoria=B][&productId=...][&refresh=1]
// refresh=1 descarta el cache propio (10 min, por año — ver ajustes-inventario.ts, CACHE_TTL_MS),
// el cache de lecturas de Odoo y el cache del calendario laboral (días hábiles/feriados), así el
// pedido siguiente baja todo de nuevo.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(() => {
    const raw = url.searchParams.get('year');
    const year = raw ? Number(raw) : currentYear();
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new ApiValidationError('year inválido');
    const categorias = url.searchParams.getAll('categoria').filter(Boolean);
    const rawProd = url.searchParams.get('productId');
    const productId = rawProd ? Number(rawProd) : undefined;
    if (productId !== undefined && !Number.isInteger(productId)) throw new ApiValidationError('productId inválido');
    if (url.searchParams.get('refresh') === '1') {
      invalidateByPrefix('ajustes-inventario:');
      invalidateByPrefix('search_read::');
      invalidateByPrefix('ref:calendar:');
    }
    // Solo se guardan las dos vistas con las que abre la pantalla: todo, o las categorías de producto final.
    const vista = categorias.length === 0 ? 'todas' : categorias.join('|') === CATEGORIAS_PRODUCTO_FINAL_AJUSTES.join('|') ? 'pf' : null;
    const nombre = productId === undefined && vista ? `ajustes-v7:${year}:${vista}` : null;
    return conGuardado(url, nombre, () => getAjustesInventario(year, { categorias, productId }));
  });
};
