import type { APIRoute } from 'astro';
import { jsonResponse } from '@/lib/api-helpers';
import { esUltimoDiaDelMes, hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { calcularMes } from '@/lib/tablero-central/calcular';
import { guardarCierreTablero } from '@/lib/supabase/tablero-central';

export const prerender = false;

/**
 * GET /api/cron/tablero-central-cierre — lo llama el cron de Vercel todos los días a las 23 h de Argentina.
 * El último día del mes guarda la foto de todos los indicadores. Ruta pública en el middleware: se autentica con
 * `Authorization: Bearer $CRON_SECRET`, igual que el cierre del SGC.
 */
export const GET: APIRoute = async ({ request }) => {
  const secreto = import.meta.env.CRON_SECRET ?? process.env.CRON_SECRET;
  if (!secreto) return jsonResponse({ ok: false, error: 'CRON_SECRET no configurado' }, { status: 500 });
  if (request.headers.get('authorization') !== `Bearer ${secreto}`) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 401 });
  try {
    const hoy = hoyArgentina();
    if (!esUltimoDiaDelMes(hoy)) return jsonResponse({ ok: true, data: { hoy, cerrados: [] } });
    const mes = mesDe(hoy);
    await guardarCierreTablero(mes, await calcularMes(mes), { usuario: 'cierre automático', automatico: true });
    return jsonResponse({ ok: true, data: { hoy, cerrados: [mes] } });
  } catch (err) {
    console.error('[cron tablero-central-cierre]', err);
    return jsonResponse({ ok: false, error: (err as Error).message }, { status: 500 });
  }
};
