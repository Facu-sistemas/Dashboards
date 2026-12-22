import type { APIRoute } from 'astro';
import { z } from 'zod';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { borrarAccion, guardarAccion, leerAcciones } from '@/lib/supabase/tablero-central-acciones';

export const prerender = false;

// Mismo permiso que el Tablero central: quien tiene el área puede ver y cargar acciones.
const puede = (l: App.Locals) => l.usuario?.areasPermitidas.includes('tablero-central') ?? false;
const SIN_PERMISO = 'No tenés acceso al Tablero central';

const accion = z.object({
  id: z.string().uuid().optional(),
  indicadorId: z.string().refine((id) => INDICADORES.some((i) => i.id === id), 'Indicador inexistente'),
  texto: z.string().trim().min(1, 'Escribí la acción').max(1000),
  estado: z.enum(['pendiente', 'en_curso', 'terminada', 'cancelada']),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  responsable: z.string().trim().max(120).nullable().optional().transform((v) => v || null),
});

const leerBody = async (request: Request) => {
  try {
    return await request.json();
  } catch {
    throw new ApiValidationError('JSON inválido');
  }
};

// GET /api/tablero-central-acciones — todas las acciones.
export const GET: APIRoute = async ({ locals }) => {
  if (!puede(locals)) return jsonResponse({ ok: false, error: SIN_PERMISO }, { status: 403 });
  return handleApiRoute(() => leerAcciones());
};

// POST — alta (sin id) o edición (con id).
export const POST: APIRoute = async ({ locals, request }) => {
  if (!puede(locals)) return jsonResponse({ ok: false, error: SIN_PERMISO }, { status: 403 });
  return handleApiRoute(async () => {
    const parsed = accion.safeParse(await leerBody(request));
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.slice(0, 3).map((i) => i.message).join('; '));
    return guardarAccion(parsed.data, locals.usuario!.username);
  });
};

// DELETE — borra una acción ({ id }).
export const DELETE: APIRoute = async ({ locals, request }) => {
  if (!puede(locals)) return jsonResponse({ ok: false, error: SIN_PERMISO }, { status: 403 });
  return handleApiRoute(async () => {
    const parsed = z.object({ id: z.string().uuid() }).safeParse(await leerBody(request));
    if (!parsed.success) throw new ApiValidationError('Id inválido');
    await borrarAccion(parsed.data.id);
    return { id: parsed.data.id };
  });
};
