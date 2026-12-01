import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guardarSeccionSgc, leerSgc } from '@/lib/supabase/calidad-sgc';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { puedeEditarSgc } from '@/lib/calidad-sgc-permisos';

export const prerender = false;

const txt = (max: number) => z.string().max(max);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const siNo = z.enum(['si', 'no', '']).optional();
const estadoItem =z.enum(['terminado', 'en_proceso', 'pendiente', 'na', 'revisar']).nullable();

const matriz = z.object({
  areas: z.array(z.object({ id: txt(40), nombre: txt(200), estados: z.record(txt(40), estadoItem) })).max(200),
  historial: z.record(z.string().regex(/^\d{4}-\d{2}$/), z.number().min(0).max(100)),
});
const checks = z.array(z.object({ id: txt(40), nombre: txt(500), grupo: txt(200), estado: estadoItem, nota: txt(2000) })).max(500);

const esquemas = {
  general: matriz,
  colchones: matriz,
  hallazgos: z
    .array(
      z.object({
        id: txt(40),
        numero: txt(40),
        fecha,
        origen: txt(200),
        requisito: txt(300),
        tipo: z.enum(['nc', 'obs', 'om']),
        descripcion: txt(8000),
        responsable: txt(200),
        impacto: txt(500),
        esfuerzo: z.enum(['ganancia_rapida', 'oportunidad', 'menor_ganancia', 'descartar']).nullable(),
        estado: z.enum(['sin_tratamiento', 'en_proceso', 'finalizado']),
        rep: txt(200),
        costoNoCalidad: siNo,
        analisisCausa: siNo,
        accionInmediata: txt(4000).optional(),
        accionCorrectiva: txt(4000).optional(),
        codigoAccion: txt(100).optional(),
        acEstado: z.enum(['abierta', 'cerrada', '']).optional(),
        accionPreventiva: txt(4000).optional(),
        inversion: siNo,
        inversionDetalle: txt(2000).optional(),
        eficacia: z.enum(['satisfactoria', 'no_satisfactoria', 'en_proceso', '']).optional(),
      })
    )
    .max(2000),
  acciones: z
    .array(
      z.object({
        id: txt(40),
        fechaReunion: fecha,
        actividad: txt(1000),
        accion: txt(1000),
        indicador: txt(300),
        responsable: txt(300),
        fechaCompromiso: fecha,
        frecuencia: txt(100),
        estado: z.enum(['pendiente', 'en_proceso', 'finalizado']),
      })
    )
    .max(3000),
  recall: checks,
  procedimientos: checks,
} as const;

const bodySchema = z.object({ seccion: z.enum(['general', 'colchones', 'hallazgos', 'acciones', 'recall', 'procedimientos']), datos: z.unknown() });

const puedeVer = (locals: App.Locals) => locals.usuario?.areasPermitidas.includes('gestion-calidad') ?? false;

// GET /api/calidad-sgc — todas las secciones guardadas del tablero SGC.
export const GET: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(() => leerSgc());
};

// POST /api/calidad-sgc — guarda una sección entera ({ seccion, datos }). Solo Laura y dev.
export const POST: APIRoute = async (context) => {
  if (!puedeVer(context.locals) || !puedeEditarSgc(context.locals.usuario))
    return jsonResponse({ ok: false, error: 'Solo Laura y el dev pueden editar el tablero SGC' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError('Sección inválida');
    const datos = esquemas[parsed.data.seccion].safeParse(parsed.data.datos);
    if (!datos.success) throw new ApiValidationError(datos.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    return guardarSeccionSgc(parsed.data.seccion, datos.data, context.locals.usuario!.username);
  });
};
