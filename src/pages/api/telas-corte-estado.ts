import type { APIRoute } from 'astro';
import { z } from 'zod';
import { leerTelasCorte, guardarTelasCorte } from '@/lib/supabase/telas-corte-estado';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/telas-corte-estado — lo guardado del tab Telas cortadas (o disponible:false si falta la tabla).
export const GET: APIRoute = async () => {
  return handleApiRoute(async () => {
    const r = await leerTelasCorte();
    return { disponible: r.disponible, datos: r.guardado?.datos ?? null, actualizadoEn: r.guardado?.actualizadoEn ?? null, actualizadoPor: r.guardado?.actualizadoPor ?? null };
  });
};

const bodySchema = z.object({
  datos: z.object({
    cortes: z
      .array(
        z.object({
          id: z.string().min(1).max(40),
          producto: z.string().min(1).max(200),
          tela: z.string().max(120),
          cantidad: z.number().int().min(0).max(9999),
          estado: z.enum(['ok', 'tela', 'producto', 'configuracion', 'confirmar']),
          nota: z.string().max(400),
        })
      )
      .max(2000),
    gestion: z.record(z.object({ accion: z.enum(['usado', 'descartado']), qty: z.number(), corte: z.string(), por: z.string(), en: z.string() })),
  }),
  base: z.string().nullable(),
});

// PUT /api/telas-corte-estado — guarda todo. Si otra persona guardó después de que se abrió la pantalla, responde 400 «CONFLICTO» y no pisa nada.
export const PUT: APIRoute = async (context) => {
  if (!context.locals.usuario?.areasPermitidas.includes('manufactura')) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    // quién gestionó cada línea lo completa el servidor (la pantalla no sabe el usuario)
    const yo = context.locals.usuario!.username;
    for (const g of Object.values(parsed.data.datos.gestion)) if (!g.por) g.por = yo;
    const r = await guardarTelasCorte(parsed.data.datos, yo, parsed.data.base);
    if (r.conflicto) throw new ApiValidationError('CONFLICTO: otra persona guardó cambios mientras tenías la pantalla abierta. Recargá para ver lo último.');
    return { actualizadoEn: r.actualizadoEn };
  });
};
