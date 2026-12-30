import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guardarHorario } from '@/lib/supabase/rrhh-horarios';
import { ENTRADA_MAXIMA, ENTRADA_MINIMA } from '@/lib/rrhh-horario';
import { puedeAdministrarRrhh } from '@/lib/rrhh-permisos';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const bodySchema = z.object({
  empleadoId: z.number().int().positive(),
  empleadoNombre: z.string().trim().min(1).max(200),
  desde: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Fecha inválida'),
  // null = borrar el horario cargado con esa fecha.
  entrada: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida')
    .refine((h) => h >= ENTRADA_MINIMA && h <= ENTRADA_MAXIMA, `La entrada tiene que estar entre las ${ENTRADA_MINIMA} y las ${ENTRADA_MAXIMA}`)
    .nullable(),
});

// POST /api/rrhh-horarios — pone o borra el horario de un empleado desde una fecha. Solo Supabase: no escribe en Odoo. Solo dev y la cuenta rrhh.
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
      await guardarHorario({ ...parsed.data, usuario: usuario!.username });
    } catch (err) {
      console.error('[rrhh-horarios]', err);
      throw new ApiValidationError(`No se pudo guardar (${err instanceof Error ? err.message : 'error desconocido'}). ¿Se corrió el SQL de la tabla rrhh_horarios en Supabase?`);
    }
    return { guardado: true };
  });
};
