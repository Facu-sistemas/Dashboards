import type { APIRoute } from 'astro';
import { z } from 'zod';
import { borrarAuditoria5s, guardarAuditoria5s, leer5s } from '@/lib/supabase/calidad-5s';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { puedeEditarSgc } from '@/lib/calidad-sgc-permisos';
import { getObjetivos5sSeguro } from '@/lib/odoo/objetivos-5s';

export const prerender = false;

const auditoria = z.object({
  id: z.string().uuid(),
  tipo: z.enum(['interior', 'exterior']),
  area: z.string().min(1).max(200),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  auditor: z.string().max(200),
  responsable: z.string().max(200),
  puntajes: z.record(z.string().max(10), z.union([z.number().int().min(1).max(5), z.literal('na')])),
  manual: z.number().min(0).max(100).nullable(),
  observaciones: z.string().max(4000),
});

const puedeVer = (locals: App.Locals) => locals.usuario?.areasPermitidas.includes('gestion-calidad') ?? false;
const puedeEditar = (locals: App.Locals) => puedeVer(locals) && puedeEditarSgc(locals.usuario);
const SIN_PERMISO = 'Solo Laura y el dev pueden cargar auditorías 5S';

const leerBody = async (request: Request) => {
  try {
    return await request.json();
  } catch {
    throw new ApiValidationError('JSON inválido');
  }
};

// GET /api/calidad-5s — todas las auditorías cargadas.
export const GET: APIRoute = async ({ locals }) => {
  if (!puedeVer(locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    const [datos, objetivos] = await Promise.all([leer5s(), getObjetivos5sSeguro()]);
    return { ...datos, objetivos };
  });
};

// POST /api/calidad-5s — alta o edición de una auditoría (upsert por id).
export const POST: APIRoute = async ({ locals, request }) => {
  if (!puedeEditar(locals)) return jsonResponse({ ok: false, error: SIN_PERMISO }, { status: 403 });
  return handleApiRoute(async () => {
    const parsed = auditoria.safeParse(await leerBody(request));
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    return guardarAuditoria5s(parsed.data, locals.usuario!.username);
  });
};

// DELETE /api/calidad-5s — borra una auditoría ({ id }).
export const DELETE: APIRoute = async ({ locals, request }) => {
  if (!puedeEditar(locals)) return jsonResponse({ ok: false, error: SIN_PERMISO }, { status: 403 });
  return handleApiRoute(async () => {
    const parsed = z.object({ id: z.string().uuid() }).safeParse(await leerBody(request));
    if (!parsed.success) throw new ApiValidationError('Id inválido');
    return borrarAuditoria5s(parsed.data.id);
  });
};
