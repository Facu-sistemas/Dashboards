import type { APIRoute } from 'astro';
import { limpiarPostulacionesViejas } from '@/lib/supabase/rrhh-postulaciones';
import { jsonResponse } from '@/lib/api-helpers';
import { conRegistro, limpiarRegistros } from '@/lib/supabase/admin-panel';

export const prerender = false;

/**
 * GET /api/cron/rrhh-postulaciones-limpieza — lo llama el cron de Vercel todos los días (vercel.json, 02:10 UTC).
 * Ruta pública en el middleware: se autentica con `Authorization: Bearer $CRON_SECRET`, como los otros crons.
 * Borra las postulaciones de "Trabajá con nosotros" con más de 12 meses (fila y CV) y los CVs subidos a medias.
 */
export const GET: APIRoute = conRegistro('rrhh-postulaciones-limpieza', async ({ request }) => {
  const secreto = import.meta.env.CRON_SECRET ?? process.env.CRON_SECRET;
  if (!secreto) return jsonResponse({ ok: false, error: 'CRON_SECRET no configurado' }, { status: 500 });
  if (request.headers.get('authorization') !== `Bearer ${secreto}`) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 401 });

  try {
    const borrado = await limpiarPostulacionesViejas();
    await limpiarRegistros();
    return jsonResponse({ ok: true, data: borrado });
  } catch (err) {
    console.error('[cron rrhh-postulaciones-limpieza]', err);
    return jsonResponse({ ok: false, error: (err as Error).message }, { status: 500 });
  }
});
