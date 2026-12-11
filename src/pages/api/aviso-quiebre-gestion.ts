import type { APIRoute } from 'astro';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { guardarGestion } from '@/lib/supabase/aviso-quiebre';

export const prerender = false;

// POST /api/aviso-quiebre-gestion — { version, sku, estado: 'en_gestion' | 'resuelto' | null, nota?: string }. El estado es de todo el equipo.
export const POST: APIRoute = async ({ locals, request }) => {
  const u = locals.usuario;
  if (!u || !u.areasPermitidas.includes('compras')) return jsonResponse({ ok: false, error: 'Sin permiso' }, { status: 403 });
  return handleApiRoute(async () => {
    const b = await request.json().catch(() => null);
    const okEstado = b && (b.estado === null || b.estado === 'en_gestion' || b.estado === 'resuelto');
    if (!b || typeof b.version !== 'string' || typeof b.sku !== 'string' || !b.sku || !okEstado) throw new ApiValidationError('Datos inválidos');
    await guardarGestion(b.version, b.sku, b.estado, String(b.nota ?? '').slice(0, 140), u.username);
    return { guardado: true };
  });
};
