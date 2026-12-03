import type { APIRoute } from 'astro';
import { z } from 'zod';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { calcularMes } from '@/lib/tablero-central/calcular';
import { guardarCierreTablero, leerCierresTablero } from '@/lib/supabase/tablero-central';

export const prerender = false;

const puedeVer = (l: App.Locals) => l.usuario?.areasPermitidas.includes('tablero-central') ?? false;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

// GET /api/tablero-central?mes=YYYY-MM — valores del mes (en vivo si es el actual o no hay foto; si no, la foto guardada) + todas las fotos para la tendencia.
export const GET: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    const actual = mesDe(hoyArgentina());
    const mes = context.url.searchParams.get('mes') ?? actual;
    if (!MES.test(mes)) throw new ApiValidationError('Mes inválido');
    const { disponible, cierres } = await leerCierresTablero();
    const foto = cierres.find((c) => c.mes === mes);
    const enVivo = mes === actual || !foto;
    const valores = enVivo ? await calcularMes(mes) : foto!.datos;
    return {
      mes,
      mesActual: actual,
      enVivo,
      valores,
      fotosDisponible: disponible,
      cierres: cierres.map((c) => ({ mes: c.mes, datos: c.datos, cerradoEn: c.cerradoEn, automatico: c.automatico })),
    };
  });
};

const bodySchema = z.object({ mes: z.string().regex(MES) });

// POST /api/tablero-central { mes } — guarda a mano la foto del mes (solo el dev). Reemplaza la anterior si existía.
export const POST: APIRoute = async (context) => {
  if (context.locals.usuario?.rol !== 'dev') return jsonResponse({ ok: false, error: 'Solo el dev puede guardar fotos del tablero' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await context.request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError('Mes inválido');
    const datos = await calcularMes(parsed.data.mes);
    await guardarCierreTablero(parsed.data.mes, datos, { usuario: context.locals.usuario!.username, automatico: false });
    return { mes: parsed.data.mes };
  });
};
