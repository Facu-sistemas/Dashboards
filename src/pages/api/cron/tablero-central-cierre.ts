import type { APIRoute } from 'astro';
import { jsonResponse } from '@/lib/api-helpers';
import { conRegistro } from '@/lib/supabase/admin-panel';
import { esUltimoDiaDelMes, hoyArgentina, mesAnterior, mesDe } from '@/lib/calidad-sgc-mes';
import { calcularMes } from '@/lib/tablero-central/calcular';
import { fotografiarPresupuestoSiguiente } from '@/lib/odoo/compras-resumen';
import { guardarCierreTablero, leerCierresTablero } from '@/lib/supabase/tablero-central';

export const prerender = false;

/**
 * GET /api/cron/tablero-central-cierre — lo llama el cron de Vercel todos los días a las 23 h de Argentina.
 * El último día del mes (28, 29, 30 o 31) guarda la foto de todos los indicadores; si el mes anterior quedó sin foto, la guarda tarde. Ruta pública en el middleware: se autentica con
 * `Authorization: Bearer $CRON_SECRET`, igual que el cierre del SGC.
 */
export const GET: APIRoute = conRegistro('tablero-central-cierre', async ({ request }) => {
  const secreto = import.meta.env.CRON_SECRET ?? process.env.CRON_SECRET;
  if (!secreto) return jsonResponse({ ok: false, error: 'CRON_SECRET no configurado' }, { status: 500 });
  if (request.headers.get('authorization') !== `Bearer ${secreto}`) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 401 });
  try {
    const hoy = hoyArgentina();
    const mes = mesDe(hoy);
    const hechos: string[] = [];
    // Red de seguridad: si el cron no corrió el último día y el mes anterior quedó sin foto, se guarda ahora (con los números de hoy).
    const { disponible, cierres } = await leerCierresTablero();
    const anterior = mesAnterior(mes);
    if (disponible && !cierres.some((c) => c.mes === anterior)) {
      await guardarCierreTablero(anterior, await calcularMes(anterior), { usuario: 'cierre automático (tardío)', automatico: true });
      hechos.push(`${anterior} (tardío)`);
    }
    // Último día del mes (28, 29, 30 o 31), a las ~23 h de Argentina.
    if (esUltimoDiaDelMes(hoy)) {
      await guardarCierreTablero(mes, await calcularMes(mes), { usuario: 'cierre automático', automatico: true });
      hechos.push(mes);
    }
    // Presupuesto de compras del mes siguiente (Compras > Resumen): se pisa cada noche hasta que el mes empieza. Si falla no afecta al cierre.
    const presupuestoCompras = await fotografiarPresupuestoSiguiente().catch((err) => {
      console.error('[cron tablero-central-cierre] presupuesto de compras', err);
      return null;
    });
    return jsonResponse({ ok: true, data: { hoy, cerrados: hechos, presupuestoCompras } });
  } catch (err) {
    console.error('[cron tablero-central-cierre]', err);
    return jsonResponse({ ok: false, error: (err as Error).message }, { status: 500 });
  }
});
