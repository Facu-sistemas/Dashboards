import type { APIRoute } from 'astro';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { editarPlanCompras } from '@/lib/compras-editores';
import { getBaseInsumos } from '@/lib/odoo/base-insumos';
import { CACHE_PREFIX_PLAN_COMPRAS } from '@/lib/odoo/plan-compras-mp';
import { borrarPrecioEditado, guardarPrecioEditado } from '@/lib/supabase/plan-compras-precios';

export const prerender = false;

// POST /api/plan-compras-precios — solo Marly, Jacqueline y dev. Guarda en Supabase (no toca Odoo).
//   { accion: 'guardar', productId, rol: 'principal'|'respaldo', precio, moneda: 'ARS'|'USD', proveedor?, motivo? }
//   { accion: 'borrar', productId, rol }   → vuelve al precio de Odoo
export const POST: APIRoute = async ({ locals, request }) => {
  if (!editarPlanCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'Solo Marly, Jacqueline o dev pueden editar los precios' }, { status: 403 });
  return handleApiRoute(async () => {
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const productId = Number(b?.productId);
    if (!Number.isInteger(productId) || productId <= 0) throw new ApiValidationError('Insumo inválido');
    const rol = b?.rol === 'respaldo' ? 'respaldo' : b?.rol === 'principal' ? 'principal' : null;
    if (!rol) throw new ApiValidationError('Rol inválido');
    if (b?.accion === 'borrar') {
      await borrarPrecioEditado(productId, rol);
    } else if (b?.accion === 'guardar') {
      const precio = typeof b.precio === 'number' ? b.precio : Number(String(b.precio ?? '').replace(',', '.'));
      if (!Number.isFinite(precio) || precio < 0 || precio > 1e9) throw new ApiValidationError('Precio inválido');
      const moneda = b.moneda === 'USD' ? 'USD' : b.moneda === 'ARS' ? 'ARS' : null;
      if (!moneda) throw new ApiValidationError('Moneda inválida (ARS o USD)');
      const { insumos } = await getBaseInsumos('todo');
      const insumo = insumos.find((i) => i.productId === productId);
      if (!insumo) throw new ApiValidationError('Ese producto no está en los insumos de Odoo');
      const proveedor = typeof b.proveedor === 'string' ? b.proveedor.trim().slice(0, 200) : '';
      const motivo = typeof b.motivo === 'string' ? b.motivo.trim().slice(0, 500) : '';
      await guardarPrecioEditado({ productId, rol, nombre: insumo.nombre, proveedor, precio, moneda, motivo }, locals.usuario!.username);
    } else {
      throw new ApiValidationError('Acción inválida');
    }
    // Solo el resultado del plan: las lecturas de Odoo (plan-compras-mp:datos:*) siguen sirviendo.
    invalidateByPrefix(`${CACHE_PREFIX_PLAN_COMPRAS}:resultado`);
    return { guardado: true };
  });
};
