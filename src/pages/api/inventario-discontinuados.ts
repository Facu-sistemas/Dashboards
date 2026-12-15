import type { APIRoute } from 'astro';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { editarCompras } from '@/lib/compras-editores';
import { guardarDiscontinuado } from '@/lib/supabase/inventario-discontinuados';

export const prerender = false;


// POST /api/inventario-discontinuados { sku, discontinuado } — true/false = marca manual, null = volver al criterio por defecto. Solo editores.
export const POST: APIRoute = async ({ locals, request }) => {
  if (!editarCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'No tenés permiso' }, { status: 403 });
  return handleApiRoute(async () => {
    const b = (await request.json().catch(() => null)) as { sku?: unknown; discontinuado?: unknown } | null;
    const sku = typeof b?.sku === 'string' ? b.sku.trim() : '';
    if (!sku || sku.length > 300) throw new ApiValidationError('SKU inválido');
    const d = b?.discontinuado;
    if (d !== null && typeof d !== 'boolean') throw new ApiValidationError('Valor inválido');
    await guardarDiscontinuado(sku, d as boolean | null, locals.usuario!.username);
    return { guardado: true };
  });
};
