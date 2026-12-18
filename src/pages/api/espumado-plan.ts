import type { APIRoute } from 'astro';
import { z } from 'zod';
import { listarPlan, guardarPlanDia } from '@/lib/supabase/espumado-plan';
import { listarEspumadoDias } from '@/lib/supabase/espumado-dia';
import { calcularFilas } from '@/lib/espumado-stock';
import { calcularPlan } from '@/lib/espumado-plan';
import { BLOQUES_CATALOGO, bloqueKey } from '@/lib/espumado-catalogo';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

function hoyLocal(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}

function sumarDia(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// GET /api/espumado-plan?fecha=AAAA-MM-DD — cortes de poliéster de ese día y el siguiente + plan calculado para el espumador.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    const parsed = fechaSchema.safeParse(url.searchParams.get('fecha') ?? sumarDia(hoyLocal(), 1));
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    const dia1 = parsed.data;
    const dia2 = sumarDia(dia1, 1);
    const hoy = hoyLocal();

    const [plan, dias] = await Promise.all([listarPlan(dia1, dia2), listarEspumadoDias(hoy)]);
    const stock = calcularFilas(dias.filas, hoy);
    return {
      dia1,
      dia2,
      stockAl: hoy,
      disponible: plan.disponible,
      stockDisponible: dias.disponible,
      lineas: plan.lineas,
      plan: calcularPlan(plan.lineas, dia1, dia2, stock),
    };
  });
};

const lineaSchema = z.object({
  origen: z.enum(['corte', 'venta', 'agrega']),
  producto: z.string().max(120),
  colchones: z.number().int().min(0).max(99999),
  tipo: z.string().min(1),
  medida: z.string().min(1),
  bloques: z.number().int().min(1).max(9999),
});

const bodySchema = z.object({
  dias: z
    .array(z.object({ fecha: fechaSchema, lineas: z.array(lineaSchema).max(300) }))
    .min(1)
    .max(2),
});

// POST /api/espumado-plan — reemplaza las líneas de cada día enviado ({ dias: [{ fecha, lineas }] }). Quien tenga acceso a Herramientas de producción.
export const POST: APIRoute = async (context) => {
  if (!context.locals.usuario?.areasPermitidas.includes('produccion')) {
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

    const validas = new Set(BLOQUES_CATALOGO.map((b) => bloqueKey(b.tipo, b.medida)));
    for (const d of parsed.data.dias) {
      const mala = d.lineas.find((l) => !validas.has(bloqueKey(l.tipo, l.medida)));
      if (mala) throw new ApiValidationError(`Medida desconocida: ${mala.tipo} ${mala.medida}`);
    }
    for (const d of parsed.data.dias) {
      await guardarPlanDia(d.fecha, d.lineas, context.locals.usuario!.username);
    }
    return { guardados: parsed.data.dias.length };
  });
};
