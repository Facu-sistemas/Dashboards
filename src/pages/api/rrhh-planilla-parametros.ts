import type { APIRoute } from 'astro';
import { z } from 'zod';
import { CAMPOS_PARAMETRO, guardarParametro } from '@/lib/supabase/rrhh-planilla-parametros';
import { puedeAdministrarRrhh } from '@/lib/rrhh-permisos';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const bodySchema = z
  .object({
    desde: fecha,
    hasta: fecha,
    // 0 = encabezado (toda la columna); si no, hr.employee.id.
    empleadoId: z.number().int().min(0),
    campo: z.enum(CAMPOS_PARAMETRO),
    // null = borrar (vuelve al valor del encabezado o al de Odoo).
    valor: z.number().min(0).max(400).nullable(),
    // Por qué se ajusta (obligatorio en cada ajuste por persona; el encabezado no lleva).
    motivo: z.string().trim().min(3, 'El motivo es obligatorio (mínimo 3 letras)').max(300).optional(),
  })
  .refine((b) => b.hasta >= b.desde, { message: 'La fecha "hasta" es anterior a "desde"' })
  .refine((b) => b.campo !== 'viaticoDias' || b.valor === null || Number.isInteger(b.valor), { message: 'El viático va en días enteros' })
  .refine((b) => b.campo !== 'presentismo' || b.valor === null || (Number.isInteger(b.valor) && b.valor <= 20), { message: 'El presentismo es un entero de 0 a 20 (en Madereros, 0 o 10)' })
  .refine((b) => (b.campo !== 'presentismo' && b.campo !== 'normalesHs') || b.empleadoId !== 0, { message: 'El presentismo y las horas normales se ajustan por persona, no en el encabezado' })
  .refine((b) => b.empleadoId === 0 || b.valor === null || b.motivo !== undefined, { message: 'Todo ajuste por persona lleva un motivo' });

// POST /api/rrhh-planilla-parametros — guarda (o borra) un parámetro de la quincena de RRHH > Planilla: el valor de la columna
// (encabezado) o el ajuste de una persona (con su motivo). Solo Supabase: no escribe en Odoo. Solo dev y la cuenta rrhh.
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
      await guardarParametro({ ...parsed.data, ...(parsed.data.valor === null ? { motivo: undefined } : {}), usuario: usuario!.username });
    } catch (err) {
      console.error('[rrhh-planilla-parametros]', err);
      throw new ApiValidationError(
        `No se pudo guardar (${err instanceof Error ? err.message : 'error desconocido'}). ¿Se corrió el SQL de la tabla rrhh_planilla_parametros en Supabase (docs/rrhh-planilla-parametros-m3.sql)?`
      );
    }
    return { guardado: true };
  });
};
