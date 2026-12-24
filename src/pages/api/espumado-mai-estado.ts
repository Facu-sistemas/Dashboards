import type { APIRoute } from 'astro';
import { z } from 'zod';
import { leerEspumadoMai, guardarEspumadoMai } from '@/lib/supabase/espumado-mai-estado';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const puede = (areas: string[] | undefined) => !!areas && (areas.includes('produccion') || areas.includes('test'));

// GET /api/espumado-mai-estado — lo guardado de la pestaña de prueba «Espumado (Mai)» (o disponible:false si falta la tabla).
export const GET: APIRoute = async () => {
  return handleApiRoute(async () => {
    const r = await leerEspumadoMai();
    return { disponible: r.disponible, datos: r.guardado?.datos ?? null, actualizadoEn: r.guardado?.actualizadoEn ?? null, actualizadoPor: r.guardado?.actualizadoPor ?? null };
  });
};

const bodySchema = z.object({
  datos: z.object({
    cargas: z.array(z.object({ f: z.string(), t: z.number(), i: z.number(), q: z.number() })).max(20000),
    ideal: z.array(z.number()).nullable(),
    agrega: z.record(z.number()),
    venta: z.record(z.number()),
    kb: z.record(z.number()),
    ped2: z.array(z.record(z.unknown())).max(5000).nullable(),
    enviados: z.record(z.string()),
  }),
  base: z.string().nullable(),
});

// PUT /api/espumado-mai-estado — guarda todo el estado. Si otra persona guardó después de que se abrió la pantalla, responde 409 y no pisa nada.
export const PUT: APIRoute = async (context) => {
  if (!puede(context.locals.usuario?.areasPermitidas)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    const r = await guardarEspumadoMai(parsed.data.datos, context.locals.usuario!.username, parsed.data.base);
    if (r.conflicto) throw new ApiValidationError('CONFLICTO: otra persona guardó cambios mientras tenías la pantalla abierta. Recargá para ver lo último.');
    return { actualizadoEn: r.actualizadoEn };
  });
};
