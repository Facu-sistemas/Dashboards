import type { APIRoute } from 'astro';
import { z } from 'zod';
import { datosParaFoto, esEmpresa, getRiesgoCredito } from '@/lib/odoo/finanzas-credito';
import { borrarFotoCredito, guardarFotoCredito, leerFotosCredito } from '@/lib/supabase/finanzas-credito-fotos';
import { getHistoricoCredito } from '@/lib/odoo/finanzas-credito-historico';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

const puedeVer = (l: App.Locals) => {
  const u = l.usuario;
  return !!u && (u.rol === 'dev' || u.areasPermitidas.includes('finanzas') || u.areasPermitidas.includes('tablero-central'));
};
const puedeCongelar = (l: App.Locals) => {
  const u = l.usuario;
  return !!u && (u.rol === 'dev' || u.areasPermitidas.includes('finanzas'));
};

// GET /api/finanzas-credito[?refresh=1] — Finanzas > Riesgo de crédito: cartera vencida, antigüedad, exposición, exceso de límite
// y las fotos congeladas. refresh=1 descarta la caché de Odoo (una vez cada 10 s, forzar-sync.ts).
export const GET: APIRoute = async ({ url, locals }) => {
  if (!puedeVer(locals)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['finanzas-credito:', 'search_read::', 'read_group::']);
  // ?historico=1: la cartera y el crédito de cada semana desde enero, reconstruidos hacia atrás (tarda unos segundos más).
  if (url.searchParams.get('historico') === '1') return handleApiRoute(() => getHistoricoCredito());
  return handleApiRoute(async () => {
    const empresa = url.searchParams.get('empresa') ?? 'todas';
    if (!esEmpresa(empresa)) throw new ApiValidationError('Empresa inválida');
    const [datos, fotos] = await Promise.all([getRiesgoCredito(empresa), leerFotosCredito()]);
    return { ...datos, fotosDisponible: fotos.disponible, fotos: fotos.fotos };
  });
};

// POST /api/finanzas-credito — "Congelar datos": guarda la foto de hoy. Los números los calcula el servidor, no el navegador.
export const POST: APIRoute = async ({ locals }) => {
  if (!puedeCongelar(locals)) return jsonResponse({ ok: false, error: 'Solo Finanzas puede congelar datos' }, { status: 403 });
  return handleApiRoute(async () => {
    forzarSincronizacion(['finanzas-credito:', 'search_read::', 'read_group::']);
    // La foto es siempre del total (todas las empresas), aunque la pantalla esté filtrada.
    const r = await getRiesgoCredito('todas');
    return guardarFotoCredito(r.asOf, datosParaFoto(r), locals.usuario!.username);
  });
};

// DELETE /api/finanzas-credito — borra una foto ({ fecha }), por si se congeló algo por error.
export const DELETE: APIRoute = async ({ locals, request }) => {
  if (!puedeCongelar(locals)) return jsonResponse({ ok: false, error: 'Solo Finanzas puede borrar fotos' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(body);
    if (!parsed.success) throw new ApiValidationError('Fecha inválida');
    return borrarFotoCredito(parsed.data.fecha);
  });
};
