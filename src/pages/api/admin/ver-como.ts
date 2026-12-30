import type { APIRoute } from 'astro';
import { z } from 'zod';
import { jsonResponse } from '@/lib/api-helpers';
import { VER_COMO_COOKIE } from '@/lib/auth-constants';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { registrarCambio, soloDev } from '@/lib/supabase/admin-panel';

export const prerender = false;

// El middleware no aplica "ver como" en esta ruta: locals.usuario es siempre el dev real.
export const POST: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;
  const parsed = z.object({ userId: z.string().uuid() }).safeParse(await context.request.json().catch(() => null));
  if (!parsed.success) return jsonResponse({ ok: false, error: 'Datos inválidos' }, { status: 400 });
  const { data } = await getSupabaseAdminClient().from('perfiles').select('username, rol').eq('id', parsed.data.userId).maybeSingle();
  if (!data || data.rol === 'dev') return jsonResponse({ ok: false, error: 'No se puede ver como esa cuenta' }, { status: 400 });
  context.cookies.set(VER_COMO_COOKIE, parsed.data.userId, { path: '/', httpOnly: true, sameSite: 'lax', secure: import.meta.env.PROD, maxAge: 60 * 60 });
  await registrarCambio(context.locals.usuario!.username, 'Entró a ver como', data.username);
  return jsonResponse({ ok: true });
};

export const DELETE: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;
  context.cookies.delete(VER_COMO_COOKIE, { path: '/' });
  return jsonResponse({ ok: true });
};
