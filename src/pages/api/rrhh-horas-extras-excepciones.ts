import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guardarExcepcion, TIPOS_EXCEPCION } from '@/lib/supabase/rrhh-horas-extras';
import { puedeAdministrarRrhh } from '@/lib/rrhh-permisos';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const bodySchema = z.object({
  empleadoId: z.number().int().positive(),
  // null = sacar la excepción (cobra normalmente).
  tipo: z.enum(TIPOS_EXCEPCION).nullable(),
  motivo: z.string().trim().max(300).nullable(),
});

// POST /api/rrhh-horas-extras-excepciones — pone o saca la excepción de horas extras de un legajo ("no cobra" / "solo
// sábados"). Vale para las próximas quincenas. Solo Supabase: no escribe en Odoo. Solo dev y la cuenta rrhh.
export const POST: APIRoute = async (context) => {
  const usuario = context.locals.usuario;
  if (!puedeAdministrarRrhh(usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    try {
      await guardarExcepcion({ ...parsed.data, motivo: parsed.data.motivo || null, usuario: usuario!.username });
    } catch (err) {
      console.error('[rrhh-horas-extras-excepciones]', err);
      throw new ApiValidationError(
        `No se pudo guardar (${err instanceof Error ? err.message : 'error desconocido'}). ¿Se corrió el SQL de docs/rrhh-horas-extras.sql en Supabase?`
      );
    }
    return { guardado: true };
  });
};
