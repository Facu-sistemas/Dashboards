import type { APIRoute } from 'astro';
import { z } from 'zod';
import { jsonResponse } from '@/lib/api-helpers';
import { cartelVigente, esPestana } from '@/lib/admin-tipos';
import { getConfigWeb, registrarLatido } from '@/lib/supabase/admin-panel';
import { comprobarBase, registrarCorte, respuestaCaida } from '@/lib/supabase/salud-base';

export const prerender = false;

const schema = z.object({
  ruta: z.string().max(120),
  visita: z.boolean(),
  /** Corte de la base que vio este navegador: se manda recién cuando la base vuelve. */
  corte: z.object({ desde: z.string().datetime(), hasta: z.string().datetime(), motivo: z.string().max(100) }).optional().catch(undefined),
});

// POST /api/latido — cada página avisa al abrirse y cada 3 min mientras está a la vista. Devuelve el cartel vigente para
// que aparezca también en las pantallas que ya estaban abiertas.
export const POST: APIRoute = async ({ request, locals }) => {
  const usuario = locals.usuario!;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonResponse({ ok: false, error: 'Datos inválidos' }, { status: 400 });
  const base = await comprobarBase();
  if (!base.ok) return respuestaCaida(base);
  if (parsed.data.corte) await registrarCorte(parsed.data.corte);
  const ruta = parsed.data.ruta.replace(/^\/|\/$/g, '');
  const pestana = esPestana(ruta);
  const conocida = pestana || ruta === '' || ruta === 'admin/usuarios';
  // Las visitas del dev no cuentan: taparían qué pestañas usa el resto.
  const contar = parsed.data.visita && pestana && usuario.rol !== 'dev';
  const [config] = await Promise.all([getConfigWeb(), conocida ? registrarLatido(usuario.id, usuario.username, ruta, contar) : null]);
  return jsonResponse({ ok: true, data: { cartel: cartelVigente(config.cartel) } });
};
