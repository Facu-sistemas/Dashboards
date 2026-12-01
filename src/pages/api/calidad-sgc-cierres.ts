import type { APIRoute } from 'astro';
import { z } from 'zod';
import { cerrarMesSgc, leerCierresSgc } from '@/lib/supabase/calidad-sgc';
import { hoyArgentina, mesAnterior, mesDe } from '@/lib/calidad-sgc-mes';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { puedeEditarSgc } from '@/lib/calidad-sgc-permisos';

export const prerender = false;

const puedeVer = (locals: App.Locals) => locals.usuario?.areasPermitidas.includes('gestion-calidad') ?? false;

// GET /api/calidad-sgc-cierres — todos los cierres mensuales con su foto del tablero.
export const GET: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(() => leerCierresSgc());
};

const bodySchema = z.object({ mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

// POST /api/calidad-sgc-cierres { mes } — cierra a mano el mes en curso (o el anterior, si quedó sin cerrar):
// guarda la foto del tablero tal como está ahora. Si el mes ya tenía cierre, lo reemplaza.
export const POST: APIRoute = async (context) => {
  if (!puedeVer(context.locals) || !puedeEditarSgc(context.locals.usuario))
    return jsonResponse({ ok: false, error: 'Solo Laura y el dev pueden cerrar meses del tablero SGC' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError('Mes inválido');
    const actual = mesDe(hoyArgentina());
    const { mes } = parsed.data;
    if (mes !== actual && mes !== mesAnterior(actual)) throw new ApiValidationError('Solo se puede cerrar el mes en curso o el anterior');
    return cerrarMesSgc(mes, { usuario: context.locals.usuario!.username, automatico: false, tardio: mes !== actual });
  });
};
