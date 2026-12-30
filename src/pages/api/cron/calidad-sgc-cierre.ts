import type { APIRoute } from 'astro';
import { cerrarMesSgc, existeCierreSgc } from '@/lib/supabase/calidad-sgc';
import { esUltimoDiaDelMes, hoyArgentina, mesAnterior, mesDe } from '@/lib/calidad-sgc-mes';
import { jsonResponse } from '@/lib/api-helpers';
import { conRegistro } from '@/lib/supabase/admin-panel';

export const prerender = false;

/**
 * GET /api/cron/calidad-sgc-cierre — lo llama el cron de Vercel todos los días a las 23 h de Argentina
 * (vercel.json, 02:xx UTC). Es ruta pública en el middleware: se autentica con el header
 * `Authorization: Bearer $CRON_SECRET` que Vercel manda solo cuando la variable CRON_SECRET está definida.
 *
 * - Último día del mes: saca la foto del tablero SGC como cierre del mes.
 * - Si el mes anterior quedó sin cierre (el cron no corrió ese día), lo cierra ahora marcado como tardío.
 */
export const GET: APIRoute = conRegistro('calidad-sgc-cierre', async ({ request }) => {
  const secreto = import.meta.env.CRON_SECRET ?? process.env.CRON_SECRET;
  if (!secreto) return jsonResponse({ ok: false, error: 'CRON_SECRET no configurado' }, { status: 500 });
  if (request.headers.get('authorization') !== `Bearer ${secreto}`) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 401 });

  try {
    const hoy = hoyArgentina();
    const mes = mesDe(hoy);
    const hechos: string[] = [];
    const anterior = mesAnterior(mes);
    if (!(await existeCierreSgc(anterior))) {
      await cerrarMesSgc(anterior, { usuario: 'cierre automático', automatico: true, tardio: true });
      hechos.push(`${anterior} (tardío)`);
    }
    if (esUltimoDiaDelMes(hoy)) {
      await cerrarMesSgc(mes, { usuario: 'cierre automático', automatico: true, tardio: false });
      hechos.push(mes);
    }
    return jsonResponse({ ok: true, data: { hoy, cerrados: hechos } });
  } catch (err) {
    console.error('[cron calidad-sgc-cierre]', err);
    return jsonResponse({ ok: false, error: (err as Error).message }, { status: 500 });
  }
});
