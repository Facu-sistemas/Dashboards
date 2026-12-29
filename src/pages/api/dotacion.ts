import type { APIRoute } from 'astro';
import { z } from 'zod';
import { invalidateByPrefix } from '@/lib/cache';
import { getDotacionOdoo } from '@/lib/odoo/dotacion';
import { leerEstadoDotacion, guardarEstadoDotacion } from '@/lib/supabase/dotacion';
import { registrarFotoPrestamos } from '@/lib/supabase/productividad-prestamos';
import { AREAS_DOTACION, MAX_HISTORIAL_DOTACION, ROLES_DOTACION } from '@/lib/dotacion';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/dotacion — personas y ausencias de Odoo (solo lectura) + lo guardado en la web (líneas, titulares, roles, coberturas).
// Con ?forzar=1 se descarta lo que quedó guardado en memoria (hasta 2 minutos) y se vuelve a leer todo de Odoo: para cuando se cambió algo allá.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    if (url.searchParams.get('forzar') === '1') {
      invalidateByPrefix('dotacion-odoo');
      invalidateByPrefix('search_read::');
    }
    const [odoo, guardado] = await Promise.all([getDotacionOdoo(), leerEstadoDotacion()]);
    return { ...odoo, disponible: guardado.disponible, estado: guardado.estado, actualizado: guardado.actualizado };
  });
};

const rol = z.enum(ROLES_DOTACION);
const bodySchema = z.object({
  lineas: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        area: z.enum(AREAS_DOTACION),
        nombre: z.string().min(1).max(60),
        nota: z.string().max(120),
        puestos: z.array(z.object({ id: z.string().min(1).max(60), rol })).max(30),
      })
    )
    .min(1)
    .max(60),
  asig: z.record(z.string(), z.number().int()),
  roles: z.record(z.string(), rol),
  cubre: z.record(z.string(), z.number().int()),
  base: z.string().max(60).nullable().optional(),
  historial: z.array(z.object({ f: z.string().max(40), msg: z.string().max(240), por: z.string().max(80) })).max(MAX_HISTORIAL_DOTACION).optional(),
});

// POST /api/dotacion — guarda el estado completo. Quien tenga acceso al área Producción.
export const POST: APIRoute = async (context) => {
  if (!context.locals.usuario?.areasPermitidas.includes('manufactura')) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    const usuario = context.locals.usuario!.username;
    const { base, ...resto } = parsed.data;
    const datos = { ...resto, historial: (resto.historial ?? []).map((h) => ({ ...h, por: h.por || usuario })) };
    const r = await guardarEstadoDotacion(datos, usuario, base ?? null);
    if (r.conflicto) throw new ApiValidationError('CONFLICTO: otra persona guardó cambios mientras tenías la pantalla abierta');
    // Foto del préstamo del día con lo recién guardado (para la Productividad). No falla el guardado si no se puede.
    invalidateByPrefix('dotacion-odoo');
    await registrarFotoPrestamos(context.locals.usuario!.username, true);
    return { guardado: true, actualizado: r.actualizado };
  });
};
