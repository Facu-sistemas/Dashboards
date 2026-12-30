import type { APIRoute } from 'astro';
import { jsonResponse } from '@/lib/api-helpers';
import { conRegistro } from '@/lib/supabase/admin-panel';
import { getPlanificador } from '@/lib/odoo/logistica-planificador';
import { guardarFoto } from '@/lib/supabase/planificador-cargas';

export const prerender = false;

/**
 * GET /api/cron/planificador-cargas-foto — lo llama el cron de Vercel a las 7 h (inicio) y a las 23 h (cierre) de Argentina y guarda el plan del día.
 * Ruta pública en el middleware: se autentica con `Authorization: Bearer $CRON_SECRET`, igual que los otros cierres.
 */
export const GET: APIRoute = conRegistro('planificador-cargas-foto', async ({ request }) => {
  const secreto = import.meta.env.CRON_SECRET ?? process.env.CRON_SECRET;
  if (!secreto) return jsonResponse({ ok: false, error: 'CRON_SECRET no configurado' }, { status: 500 });
  if (request.headers.get('authorization') !== `Bearer ${secreto}`) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 401 });
  try {
    const horaAr = (new Date().getUTCHours() + 21) % 24;
    const momento = horaAr < 14 ? 'inicio' : 'cierre';
    const datos = await getPlanificador();
    return jsonResponse({ ok: true, data: { fecha: datos.hoy, momento, guardada: await guardarFoto(datos, momento) } });
  } catch (err) {
    console.error('[cron planificador-cargas-foto]', err);
    return jsonResponse({ ok: false, error: (err as Error).message }, { status: 500 });
  }
});
