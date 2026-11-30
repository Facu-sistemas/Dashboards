import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getEmpleadosActivos } from '@/lib/odoo/employees';
import { borrarEncuestaIa, guardarEncuestaIa, leerEncuestasIa } from '@/lib/supabase/encuesta-ia';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import {
  AHORROS,
  CAPACITACION,
  FRECUENCIAS,
  HERRAMIENTAS,
  PAGOS,
  TIEMPOS,
  USA_OPCIONES,
  USOS,
  type EncuestaIaDatos,
} from '@/components/test/encuesta-ia-types';

export const prerender = false;

const ids = <T extends readonly { id: string }[]>(lista: T) =>
  z.enum(lista.map((o) => o.id) as [T[number]['id'], ...T[number]['id'][]]);

const respuestasSchema = z.object({
  usa: ids(USA_OPCIONES),
  herramientas: z.array(ids(HERRAMIENTAS)).max(HERRAMIENTAS.length),
  otraHerramienta: z.string().max(200),
  frecuencia: ids(FRECUENCIAS),
  tiempo: ids(TIEMPOS),
  usos: z.array(ids(USOS)).max(USOS.length),
  otroUso: z.string().max(200),
  dominio: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  ahorro: ids(AHORROS),
  pago: ids(PAGOS),
  capacitacion: ids(CAPACITACION),
  comentarios: z.string().max(2000),
});

const bodySchema = z.object({
  empleadoId: z.number().int().positive(),
  empleadoNombre: z.string().min(1).max(200),
  departamento: z.string().max(200).nullable(),
  respuestas: respuestasSchema,
});

const puedeVer = (locals: App.Locals) => locals.usuario?.areasPermitidas.includes('test') ?? false;
const noAutorizado = () => jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });

async function leerBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiValidationError('JSON inválido');
  }
}

// GET /api/encuesta-ia — encuestas cargadas + empleados activos de Odoo (hr.employee, solo lectura).
export const GET: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return noAutorizado();
  return handleApiRoute(async (): Promise<EncuestaIaDatos> => {
    const [guardado, empleados] = await Promise.all([leerEncuestasIa(), getEmpleadosActivos()]);
    return { ...guardado, empleados };
  });
};

// POST /api/encuesta-ia — guarda (o reemplaza) la encuesta de un empleado.
export const POST: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return noAutorizado();
  return handleApiRoute(async () => {
    const parsed = bodySchema.safeParse(await leerBody(context.request));
    if (!parsed.success) {
      throw new ApiValidationError(parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    return guardarEncuestaIa({ ...parsed.data, encuestador: context.locals.usuario!.username });
  });
};

// DELETE /api/encuesta-ia — borra la encuesta de un empleado ({ empleadoId }).
export const DELETE: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return noAutorizado();
  return handleApiRoute(async () => {
    const parsed = z.object({ empleadoId: z.number().int().positive() }).safeParse(await leerBody(context.request));
    if (!parsed.success) throw new ApiValidationError('empleadoId inválido');
    return borrarEncuestaIa(parsed.data.empleadoId);
  });
};
