import type { APIRoute } from 'astro';
import { z } from 'zod';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { proximoCierre } from '@/lib/tablero-central/proximo-cierre';
import { RESOLVERS } from '@/lib/tablero-central/resolvers';
import { calcularIndicadores, calcularMes, type ValoresMes } from '@/lib/tablero-central/calcular';
import { withTtlCache } from '@/lib/cache';
import { actualizarIndicadoresCierre, guardarCierreTablero, leerCierresTablero } from '@/lib/supabase/tablero-central';
import { borrarCacheIndicadores, claveSerie, claveValor, guardarCache, leerCacheDelMes } from '@/lib/supabase/tablero-central-cache';

export const prerender = false;

const puedeVer = (l: App.Locals) => l.usuario?.areasPermitidas.includes('tablero-central') ?? false;
function mesesHasta(mes: string, n: number): string[] {
  let y = Number(mes.slice(0, 4));
  let m = Number(mes.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m--;
    if (m === 0) {
      m = 12;
      y--;
    }
  }
  return out;
}
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Detalle de un cálculo que falló: ese resultado no pisa la caché (se sigue mostrando el último bueno). */
const ERROR_CALCULO = 'No se pudo calcular ahora';

/** Versión desplegada: una línea guardada por otra versión pudo calcularse con otra fórmula, así que no se reutiliza. */
const VERSION = import.meta.env.VERCEL_GIT_COMMIT_SHA ?? 'local';

const cierresCacheados = () => withTtlCache('tablero-central:cierres', 60_000, leerCierresTablero);

async function valorDelMes(id: string, mes: string, actual: string, cierres: { mes: string; datos: ValoresMes }[]) {
  const foto = cierres.find((c) => c.mes === mes)?.datos[id];
  const ind = INDICADORES.find((i) => i.id === id);
  // Una foto guardada antes de que el indicador pasara a acumulado tiene el valor del mes suelto: se recalcula.
  // Lo mismo si le faltan el trimestre y el acumulado exactos (presupuestos por área: esas fotos además medían una sola empresa).
  if (foto && mes !== actual && (!ind?.serieAcumulada || foto.serieAcumulada) && (!ind?.periodoExacto || foto.periodos)) return foto;
  const fn = ind?.resolver ? RESOLVERS[ind.resolver] : undefined;
  if (!fn) return { valor: null };
  return withTtlCache(`tablero-central:${id}:${mes}`, mes === actual ? 120_000 : 3_600_000, async () => {
    try {
      return await fn({ mes });
    } catch (err) {
      console.error(`[tablero-central] ${id}`, err);
      return { valor: null, detalle: ERROR_CALCULO };
    }
  });
}

// GET /api/tablero-central?mes=YYYY-MM — datos livianos del período y la caché del mes (sin calcular nada contra Odoo).
// GET ...&ind=<id> — valor de ese indicador en el mes (foto guardada si el mes ya cerró; si no, en vivo).
// GET ...&ind=<id>&tendencia=1 — su valor en los 12 meses hasta el pedido, de a 3 por vez para no castigar a Odoo.
// Se calcula indicador por indicador para que la pantalla vaya mostrando cada tarjeta apenas está lista.
export const GET: APIRoute = async (context) => {
  if (!puedeVer(context.locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    const actual = mesDe(hoyArgentina());
    const mes = context.url.searchParams.get('mes') ?? actual;
    if (!MES.test(mes)) throw new ApiValidationError('Mes inválido');
    const { disponible, cierres } = await cierresCacheados();
    const id = context.url.searchParams.get('ind');
    if (id) {
      if (!INDICADORES.some((i) => i.id === id)) throw new ApiValidationError('Indicador inválido');
      // Cada cálculo fresco se guarda en la caché, para que la próxima apertura lo muestre al instante.
      if (context.url.searchParams.get('tendencia') !== '1') {
        const r = await valorDelMes(id, mes, actual, cierres);
        if ('detalle' in r && r.detalle === ERROR_CALCULO) return r;
        return { ...r, calculadoEn: await guardarCache(claveValor(id, mes), r) };
      }
      const meses = mesesHasta(mes, 12);
      const res: { valor: number | null; objetivo?: number; detalle?: string }[] = [];
      for (let i = 0; i < meses.length; i += 3) {
        res.push(...(await Promise.all(meses.slice(i, i + 3).map((m) => valorDelMes(id, m, actual, cierres)))));
      }
      // Con algún mes fallido queda sin versión: la próxima apertura la vuelve a calcular en vez de reutilizarla.
      const version = res.some((r) => r.detalle === ERROR_CALCULO) ? null : VERSION;
      const tendencia = { version, meses, serie: res.map((r) => r.valor), objetivos: res.map((r) => r.objetivo ?? null) };
      return { ...tendencia, calculadoEn: await guardarCache(claveSerie(id, mes), tendencia) };
    }
    return {
      mes,
      mesActual: actual,
      version: VERSION,
      enVivo: mes === actual || !cierres.some((c) => c.mes === mes),
      fotosDisponible: disponible,
      esDev: context.locals.usuario?.rol === 'dev',
      // Áreas a las que puede entrar quien mira: una tarjeta solo es un link si el detalle vive en un área permitida (si no, daría 404).
      areasPermitidas: context.locals.usuario?.areasPermitidas ?? [],
      proximaFoto: proximoCierre(actual, cierres.map((c) => c.mes)),
      meses: [...new Set([actual, ...cierres.map((c) => c.mes)])].sort().reverse(),
      // Últimos valores y líneas calculados de este mes: la pantalla los pinta al instante y los refresca por detrás.
      cache: await leerCacheDelMes(mes),
    };
  });
};

const bodySchema = z.object({ mes: z.string().regex(MES), indicadores: z.array(z.string()).min(1).optional() });

// POST /api/tablero-central { mes } — guarda a mano la foto del mes (solo el dev). Reemplaza la anterior si existía.
// POST ... { mes, indicadores: ['id', ...] } — recalcula SOLO esos indicadores y los mezcla en la foto ya guardada del mes (no crea
// fotos ni toca los demás indicadores ni quién/cuándo la cerró). Sirve para corregir fotos viejas cuando cambia una fórmula.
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
    if (parsed.data.indicadores) {
      const ids = parsed.data.indicadores;
      const invalido = ids.find((id) => !INDICADORES.some((i) => i.id === id));
      if (invalido) throw new ApiValidationError(`Indicador inválido: ${invalido}`);
      const { valores, fallidos } = await calcularIndicadores(parsed.data.mes, ids);
      // Un cálculo que falló (o devolvió el aviso de error) no pisa lo que ya había en la foto.
      for (const [id, r] of Object.entries(valores)) if (r.detalle === ERROR_CALCULO) {
        delete valores[id];
        fallidos.push(id);
      }
      const antes = Object.keys(valores).length ? await actualizarIndicadoresCierre(parsed.data.mes, valores) : null;
      if (antes === null) return { mes: parsed.data.mes, sinFoto: Object.keys(valores).length > 0, actualizados: [], fallidos };
      await borrarCacheIndicadores(Object.keys(valores));
      return {
        mes: parsed.data.mes,
        sinFoto: false,
        fallidos,
        actualizados: Object.keys(valores).map((id) => ({ id, antes: antes[id], despues: valores[id] })),
      };
    }
    const datos = await calcularMes(parsed.data.mes);
    await guardarCierreTablero(parsed.data.mes, datos, { usuario: context.locals.usuario!.username, automatico: false });
    return { mes: parsed.data.mes };
  });
};
