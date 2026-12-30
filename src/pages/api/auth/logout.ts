import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { jsonResponse } from '@/lib/api-helpers';
import { SESSION_STARTED_COOKIE, VER_COMO_COOKIE } from '@/lib/auth-constants';
import { claveSesion, olvidarSesion } from '@/lib/sesion-cache';

export const prerender = false;

// POST /api/auth/logout
export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  olvidarSesion(claveSesion(context.request.headers.get('Cookie')));
  await supabase.auth.signOut();
  context.cookies.delete(SESSION_STARTED_COOKIE, { path: '/' });
  context.cookies.delete(VER_COMO_COOKIE, { path: '/' });
  return jsonResponse({ ok: true });
};
