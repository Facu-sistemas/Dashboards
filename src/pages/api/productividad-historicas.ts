import type { APIRoute } from 'astro';
import { z } from 'zod';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { guardarHorasHistoricas, leerHorasHistoricas } from '@/lib/supabase/productividad-horas-historicas';

export const prerender = false;

// Mismo permiso que /api/productividad-puestos: dev o quien tenga el área Test (son horas de personas).
const puede = (l: App.Locals) => !!l.usuario && (l.usuario.rol === 'dev' || l.usuario.areasPermitidas.includes('test'));

const horas = z.number().min(0).max(100000).nullable().optional();
const cuerpo = z.object({
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  living: horas,
  colchones: horas,
  apoyo: horas,
});

// GET /api/productividad-historicas — horas cargadas a mano de los meses sin fichadas en Odoo.
export const GET: APIRoute = async ({ locals }) => {
  if (!puede(locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(() => leerHorasHistoricas());
};

// POST { mes, living?, colchones?, apoyo? } — guarda (número) o borra (null) las horas de ese mes.
export const POST: APIRoute = async ({ locals, request }) => {
  if (!puede(locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = cuerpo.safeParse(body);
    if (!parsed.success) throw new ApiValidationError('Datos inválidos: revisá el mes y que las horas sean números');
    const { mes, ...valores } = parsed.data;
    const limpios = Object.fromEntries(Object.entries(valores).filter(([, v]) => v !== undefined)) as Record<string, number | null>;
    await guardarHorasHistoricas(mes, limpios, locals.usuario!.username);
    return { ok: true };
  });
};
