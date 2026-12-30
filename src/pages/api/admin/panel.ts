import type { APIRoute } from 'astro';
import { z } from 'zod';
import vercel from '../../../../vercel.json';
import { estadoCron, esPestana, type EstadoServicio, type EstadoSistema } from '@/lib/admin-tipos';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { searchCount } from '@/lib/odoo/client';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { listCortes } from '@/lib/supabase/salud-base';
import {
  getConfigWeb,
  getUsoPestanas,
  guardarConfigWeb,
  listCorridas,
  listHistorial,
  listPresencia,
  registrarCambio,
  soloDev,
} from '@/lib/supabase/admin-panel';

export const prerender = false;

const ESPERA_MS = 10_000;

async function medir(nombre: string, fn: () => Promise<unknown>): Promise<EstadoServicio> {
  const t = Date.now();
  let reloj: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([fn(), new Promise((_, no) => (reloj = setTimeout(() => no(new Error(`No respondió en ${ESPERA_MS / 1000} s`)), ESPERA_MS)))]);
    return { nombre, ok: true, ms: Date.now() - t };
  } catch (err) {
    return { nombre, ok: false, ms: Date.now() - t, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(reloj);
  }
}

async function getSistema(): Promise<EstadoSistema> {
  const horarios = new Map<string, string[]>();
  for (const c of vercel.crons) {
    const cron = c.path.split('/').pop()!;
    horarios.set(cron, [...(horarios.get(cron) ?? []), c.schedule]);
  }
  const [servicios, corridas, cortes] = await Promise.all([
    Promise.all([
      // El id distinto en cada consulta evita que responda la memoria corta del cliente en vez de Odoo.
      medir('Odoo', () => searchCount('res.company', [['id', '!=', -(Date.now() % 1_000_000) - 1]])),
      medir('Supabase', async () => {
        const { error } = await getSupabaseAdminClient().from('perfiles').select('id').limit(1);
        if (error) throw new Error(error.message);
      }),
    ]),
    listCorridas().catch(() => []),
    listCortes().catch(() => []),
  ]);
  const env = import.meta.env;
  return {
    cortes,
    servicios,
    version: env.VERCEL_GIT_COMMIT_SHA
      ? { commit: env.VERCEL_GIT_COMMIT_SHA.slice(0, 7), mensaje: env.VERCEL_GIT_COMMIT_MESSAGE?.split('\n')[0] ?? '', rama: env.VERCEL_GIT_COMMIT_REF ?? '' }
      : null,
    crons: corridas && [...horarios].map(([cron, hs]) => estadoCron(cron, hs, corridas)),
  };
}

// GET /api/admin/panel?ver=historial|sistema|uso|conectados|avisos — solo dev.
export const GET: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;
  const q = context.url.searchParams;
  switch (q.get('ver')) {
    case 'historial':
      return handleApiRoute(async () => ({ filas: await listHistorial() }));
    case 'sistema':
      return handleApiRoute(getSistema);
    case 'uso': {
      const dias = Number(q.get('dias'));
      return handleApiRoute(async () => ({ filas: await getUsoPestanas([7, 30, 90].includes(dias) ? dias : 30) }));
    }
    case 'conectados':
      return handleApiRoute(async () => ({ filas: await listPresencia() }));
    case 'avisos':
      return handleApiRoute(() => getConfigWeb(true));
    default:
      return jsonResponse({ ok: false, error: 'Sección desconocida' }, { status: 400 });
  }
};

const avisosSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('cartel'),
    texto: z.string().trim().min(1, 'Falta el texto').max(200),
    tono: z.enum(['info', 'aviso', 'urgente']),
    minutos: z.number().int().positive().max(60 * 24 * 30).nullable(),
  }),
  z.object({ type: z.literal('sacarCartel') }),
  z.object({
    type: z.literal('mantenimiento'),
    ruta: z.string().refine(esPestana, 'Pestaña desconocida'),
    /** null = volver a habilitarla. */
    mensaje: z.string().trim().max(300).nullable(),
  }),
]);

// PUT /api/admin/panel — cartel global y mantenimiento por pestaña.
export const PUT: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;
  const parsed = avisosSchema.safeParse(await context.request.json().catch(() => null));
  if (!parsed.success) return jsonResponse({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 });
  const actor = context.locals.usuario!.username;
  const d = parsed.data;
  try {
    if (d.type === 'cartel') {
      const hasta = d.minutos ? new Date(Date.now() + d.minutos * 60_000).toISOString() : null;
      await guardarConfigWeb('cartel', { texto: d.texto, tono: d.tono, hasta, id: crypto.randomUUID() }, actor);
      await registrarCambio(actor, 'Publicó un cartel', '', d.texto);
    } else if (d.type === 'sacarCartel') {
      await guardarConfigWeb('cartel', null, actor);
      await registrarCambio(actor, 'Sacó el cartel', '');
    } else {
      const { [d.ruta]: _, ...resto } = (await getConfigWeb(true)).mantenimiento;
      const nuevo = d.mensaje === null ? resto : { ...resto, [d.ruta]: d.mensaje };
      await guardarConfigWeb('mantenimiento', nuevo, actor);
      await registrarCambio(actor, d.mensaje === null ? 'Sacó de mantenimiento' : 'Puso en mantenimiento', '', d.ruta);
    }
    return jsonResponse({ ok: true, data: await getConfigWeb(true) });
  } catch (err) {
    return jsonResponse({ ok: false, error: err instanceof Error ? err.message : 'No se pudo guardar' }, { status: 500 });
  }
};
