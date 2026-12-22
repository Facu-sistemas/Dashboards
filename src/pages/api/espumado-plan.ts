import type { APIRoute } from 'astro';
import { z } from 'zod';
import { listarPlan, guardarPlanDia } from '@/lib/supabase/espumado-plan';
import { listarEspumadoDias } from '@/lib/supabase/espumado-dia';
import { calcularFilas } from '@/lib/espumado-stock';
import { calcularPlan } from '@/lib/espumado-plan';
import { leerCorteSheet, CORTE_SHEET_URL, type CorteIgnorada, type CorteLinea } from '@/lib/espumado-corte-sheet';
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

const MAX_DIAS = 7;

// GET /api/espumado-plan?desde=AAAA-MM-DD&hasta=AAAA-MM-DD — cortes de poliéster del rango (hasta 7 días) + plan calculado para el espumador.
// Sin parámetros: mañana y pasado. `fecha` (un solo día + el siguiente) queda por compatibilidad.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    const hoy = hoyLocal();
    const desdeP = fechaSchema.safeParse(url.searchParams.get('desde') ?? url.searchParams.get('fecha') ?? sumarDia(hoy, 1));
    if (!desdeP.success) throw new ApiValidationError(desdeP.error.issues.map((i) => i.message).join('; '));
    const desde = desdeP.data;
    const hastaP = fechaSchema.safeParse(url.searchParams.get('hasta') ?? sumarDia(desde, 1));
    if (!hastaP.success) throw new ApiValidationError(hastaP.error.issues.map((i) => i.message).join('; '));
    const hasta = hastaP.data;
    if (hasta < desde) throw new ApiValidationError('«Hasta» no puede ser anterior a «desde»');
    const dias: string[] = [];
    for (let d = desde; d <= hasta; d = sumarDia(d, 1)) dias.push(d);
    if (dias.length > MAX_DIAS) throw new ApiValidationError(`El rango puede tener hasta ${MAX_DIAS} días`);
    const enRango = new Set(dias);

    // El corte de poliéster se lee en vivo de la hoja de Google de Mai; si Google no responde se cae a lo cargado a mano en la web.
    const [plan, stockDias, sheet] = await Promise.all([
      listarPlan(desde, hasta),
      listarEspumadoDias(hoy),
      leerCorteSheet(hoy).then(
        (r) => ({ ok: true as const, r }),
        (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : 'No se pudo leer la hoja' })
      ),
    ]);
    const stock = calcularFilas(stockDias.filas, hoy);

    const corteHoja: CorteLinea[] = sheet.ok ? sheet.r.lineas.filter((l) => enRango.has(l.fecha)) : [];
    const ignoradas: CorteIgnorada[] = sheet.ok ? sheet.r.ignoradas.filter((l) => enRango.has(l.fecha)) : [];
    const lineasPlan = sheet.ok
      ? [
          ...plan.lineas.filter((l) => l.origen !== 'corte'),
          ...corteHoja.map((l) => ({ fecha: l.fecha, origen: 'corte' as const, producto: l.producto, colchones: l.colchones, tipo: l.tipo, medida: l.medida, bloques: l.bloques })),
        ]
      : plan.lineas;

    return {
      desde,
      hasta,
      dias,
      stockAl: hoy,
      disponible: plan.disponible,
      stockDisponible: stockDias.disponible,
      // Solo lo que se carga a mano (venta, agrega y, si la hoja falló, el corte). El corte de la hoja va aparte y no se guarda.
      lineas: plan.lineas.filter((l) => !sheet.ok || l.origen !== 'corte'),
      corte: {
        origen: sheet.ok ? ('hoja' as const) : ('web' as const),
        error: sheet.ok ? null : sheet.error,
        url: CORTE_SHEET_URL,
        lineas: corteHoja,
        ignoradas,
        diasEnHoja: sheet.ok ? sheet.r.fechas.filter((f) => enRango.has(f)) : [],
      },
      plan: calcularPlan(lineasPlan, dias, stock),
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
    .max(MAX_DIAS),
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
