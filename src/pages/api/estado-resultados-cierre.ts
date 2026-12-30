import type { APIContext, APIRoute } from 'astro';
import { z } from 'zod';
import { jsonResponse } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { PCT_DESPERDICIO } from '@/lib/estado-resultados-calc';
import { getMesErVivo } from '@/lib/odoo/estado-resultados';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { soloDev } from '@/lib/supabase/admin-panel';
import { guardarCierreEr, reabrirCierreEr } from '@/lib/supabase/er-cierres';

export const prerender = false;

const body = z.object({ mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
const error = (texto: string, status: number) => jsonResponse({ ok: false, error: texto }, { status });
const leerMes = async (c: APIContext) => body.safeParse(await c.request.json().catch(() => null)).data?.mes;

// POST /api/estado-resultados-cierre { mes } — lee el mes de Odoo sin caché y guarda la foto. Desde ahí el mes no se recalcula.
export const POST: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;
  const mes = await leerMes(context);
  if (!mes) return error('Mes inválido', 400);
  if (mes >= getArgentinaTodayIso().slice(0, 7)) return error('Solo se puede cerrar un mes terminado', 400);
  if (PCT_DESPERDICIO[mes] === undefined) return error('Ese mes no tiene % de desperdicio cargado: se cerraría con desperdicio 0', 400);
  try {
    for (const p of ['estado-resultados:', 'facturacion-test:', 'search_read::', 'read_group::']) invalidateByPrefix(p);
    if (!(await guardarCierreEr(mes, await getMesErVivo(mes), context.locals.usuario!.username))) return error('Ese mes ya está cerrado', 409);
    invalidateByPrefix('er-cierre:');
    return jsonResponse({ ok: true });
  } catch (err) {
    console.error('[er-cierre]', err);
    return error((err as Error).message, 500);
  }
};

// DELETE /api/estado-resultados-cierre { mes } — reabre el mes: vuelve a calcularse en vivo. La foto queda en el historial.
export const DELETE: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;
  const mes = await leerMes(context);
  if (!mes) return error('Mes inválido', 400);
  try {
    if (!(await reabrirCierreEr(mes, context.locals.usuario!.username))) return error('Ese mes no está cerrado', 409);
    invalidateByPrefix('er-cierre:');
    return jsonResponse({ ok: true });
  } catch (err) {
    console.error('[er-cierre]', err);
    return error((err as Error).message, 500);
  }
};
