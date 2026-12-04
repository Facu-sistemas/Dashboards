import type { APIRoute } from 'astro';
import { z } from 'zod';
import { ESTADOS_POSTULACION } from '@/lib/postulaciones';
import { actualizarPostulacion, borrarPostulacion, linkCv, listarPostulaciones } from '@/lib/supabase/rrhh-postulaciones';
import { puedeAdministrarRrhh } from '@/lib/rrhh-permisos';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/rrhh-postulaciones — listado para RRHH > Postulaciones.
// GET /api/rrhh-postulaciones?cv=<id> — redirige a un link firmado (5 min) para ver el CV.
// Solo dev y la cuenta rrhh: son datos personales de postulantes.
export const GET: APIRoute = async (context) => {
  if (!puedeAdministrarRrhh(context.locals.usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  const cv = context.url.searchParams.get('cv');
  if (cv) {
    if (!z.string().uuid().safeParse(cv).success) return jsonResponse({ ok: false, error: 'id inválido' }, { status: 400 });
    const link = await linkCv(cv);
    if (!link) return jsonResponse({ ok: false, error: 'Esta postulación no tiene CV.' }, { status: 404 });
    return new Response(null, { status: 302, headers: { Location: link, 'Cache-Control': 'no-store' } });
  }
  return handleApiRoute(() => listarPostulaciones());
};

const patchSchema = z
  .object({
    id: z.string().uuid(),
    estado: z.enum(ESTADOS_POSTULACION).optional(),
    nota: z.string().max(1000).nullable().optional(),
  })
  .refine((b) => b.estado !== undefined || b.nota !== undefined, { message: 'Nada para cambiar' });

// PATCH /api/rrhh-postulaciones — cambia el estado o la nota interna. Guarda quién y cuándo.
export const PATCH: APIRoute = async (context) => {
  const usuario = context.locals.usuario;
  if (!puedeAdministrarRrhh(usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    const { id, ...cambios } = parsed.data;
    await actualizarPostulacion(id, cambios, usuario!.username);
    return { guardado: true };
  });
};

const deleteSchema = z.object({ id: z.string().uuid() });

// DELETE /api/rrhh-postulaciones — borra una postulación y su CV, a pedido de RRHH (botón "Borrar" con confirmación).
// No tiene vuelta atrás. Solo dev y la cuenta rrhh; queda registrado en el log del servidor quién la borró.
export const DELETE: APIRoute = async (context) => {
  const usuario = context.locals.usuario;
  if (!puedeAdministrarRrhh(usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError('id inválido');
    const borrada = await borrarPostulacion(parsed.data.id);
    if (!borrada) throw new ApiValidationError('La postulación ya no existe.');
    console.info('[rrhh-postulaciones] borrada', parsed.data.id, 'por', usuario!.username);
    return { borrada: true };
  });
};
