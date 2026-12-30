import type { APIRoute } from 'astro';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { editarPlanCompras } from '@/lib/compras-editores';
import { CACHE_PREFIX_PLAN_COMPRAS } from '@/lib/odoo/plan-compras-mp';
import { borrarCondicionOc, guardarCondicionOc } from '@/lib/supabase/plan-compras-condicion-oc';

export const prerender = false;

// POST /api/plan-compras-condicion-oc — solo quien edita el plan de compras. Guarda en Supabase (no toca Odoo).
//   { accion: 'guardar', proveedor, sobreOc: boolean, pctOc: 0..100, diasAntesLlegada: 0..365 }
//   { accion: 'borrar', proveedor }   → vuelve al término de pago de Odoo
export const POST: APIRoute = async ({ locals, request }) => {
  if (!editarPlanCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'No tenés permiso para editar las condiciones de pago' }, { status: 403 });
  return handleApiRoute(async () => {
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const proveedor = typeof b?.proveedor === 'string' ? b.proveedor.trim().slice(0, 200) : '';
    if (!proveedor) throw new ApiValidationError('Proveedor inválido');
    if (b?.accion === 'borrar') {
      await borrarCondicionOc(proveedor);
    } else if (b?.accion === 'guardar') {
      const num = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.')));
      const pctOc = num(b.pctOc);
      const diasAntesLlegada = Math.round(num(b.diasAntesLlegada));
      if (!Number.isFinite(pctOc) || pctOc < 0 || pctOc > 100) throw new ApiValidationError('El % al emitir la OC va de 0 a 100');
      if (!Number.isFinite(diasAntesLlegada) || diasAntesLlegada < 0 || diasAntesLlegada > 365) throw new ApiValidationError('Los días antes de la llegada van de 0 a 365');
      await guardarCondicionOc({ proveedor, sobreOc: b.sobreOc !== false, pctOc, diasAntesLlegada }, locals.usuario!.username);
    } else {
      throw new ApiValidationError('Acción inválida');
    }
    invalidateByPrefix(`${CACHE_PREFIX_PLAN_COMPRAS}:resultado`);
    return { guardado: true };
  });
};
