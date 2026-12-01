import type { APIRoute } from 'astro';
import { z } from 'zod';
import { guardarPago } from '@/lib/supabase/rrhh-horas-extras';
import { puedeAdministrarRrhh } from '@/lib/rrhh-permisos';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const bodySchema = z
  .object({
    desde: fecha,
    hasta: fecha,
    empleadoId: z.number().int().positive(),
    // null = borrar el ajuste (a pagar vuelve al calculado). Un decimal como máximo (numeric(5,1)).
    aPagar: z
      .number()
      .min(0)
      .max(999)
      .refine((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9, { message: 'A pagar admite un decimal como máximo' })
      .nullable(),
    calculado: z.number().min(0).max(9999),
    motivo: z.string().trim().max(300).nullable(),
  })
  .refine((b) => b.hasta >= b.desde, { message: 'La fecha "hasta" es anterior a "desde"' })
  .refine((b) => b.aPagar === null || (b.motivo !== null && b.motivo.length > 0), { message: 'Escribí el motivo del ajuste' });

// POST /api/rrhh-horas-extras-pago — guarda (o borra) el ajuste de "a pagar" de una persona en una quincena. Solo Supabase:
// no escribe en Odoo. Solo dev y la cuenta rrhh.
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
      await guardarPago({ ...parsed.data, usuario: usuario!.username });
    } catch (err) {
      console.error('[rrhh-horas-extras-pago]', err);
      throw new ApiValidationError(
        `No se pudo guardar (${err instanceof Error ? err.message : 'error desconocido'}). ¿Se corrió el SQL de docs/rrhh-horas-extras.sql en Supabase?`
      );
    }
    return { guardado: true };
  });
};
