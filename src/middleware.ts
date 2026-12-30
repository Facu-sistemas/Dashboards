import { defineMiddleware } from 'astro:middleware';
import { createSupabaseServerClient } from './lib/supabase/server';
import { AREA_SLUGS } from './lib/areas.config';
import { SESSION_STARTED_COOKIE, VER_COMO_COOKIE } from './lib/auth-constants';
import { getSupabaseAdminClient } from './lib/supabase/admin';
import { jsonResponse } from './lib/api-helpers';
import { comprobarBase, paginaCaida, respuestaCaida, sinRespuesta } from './lib/supabase/salud-base';
import { DEMO_MODE } from './lib/demo/flag';
import { claveSesion, guardarSesion, leerSesion, olvidarSesion } from './lib/sesion-cache';

interface SesionValidada {
  usuario: NonNullable<App.Locals['usuario']>;
  sesionMaxMinutos: number | null;
}

// Reachable without a session — everything else redirects to /login.
// Static assets (favicon, /_astro/* build output, etc.) are matched by
// isStaticAsset below instead of listed here.
// Los /api/cron/* los llama Vercel Cron sin sesión: cada uno valida el header Bearer CRON_SECRET por su cuenta.
// /api/postulaciones: formulario público "Trabajá con nosotros" del sitio fronteraliving.com (valida origen por su cuenta).
const PUBLIC_PATHS = new Set([
  '/login',
  '/404',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/cron/calidad-sgc-cierre',
  '/api/cron/tablero-central-cierre',
  '/api/cron/rrhh-postulaciones-limpieza',
  '/api/cron/planificador-cargas-foto',
  '/api/postulaciones',
]);
// Portal de empleados: entra con la cara y tiene su propia sesión (cookie firmada, ver lib/empleado-sesion.ts);
// cada /api/empleados/* la valida por su cuenta.
const esPortalEmpleados = (p: string) => p === '/empleados' || p.startsWith('/api/empleados/');

/** Cuenta que un dev está mirando con "Ver como". null si no existe más, es dev o está vacía. */
async function leerCuentaVista(id: string): Promise<SesionValidada['usuario'] | null> {
  const clave = `ver-como:${id}`;
  const guardada = leerSesion<SesionValidada['usuario']>(clave);
  if (guardada) return guardada;
  const admin = getSupabaseAdminClient();
  const [{ data: perfil }, lider, { data: permisos }] = await Promise.all([
    admin.from('perfiles').select('id, username, rol').eq('id', id).maybeSingle(),
    admin.from('perfiles').select('es_lider').eq('id', id).maybeSingle(),
    admin.from('permisos_modulo').select('area_slug').eq('user_id', id).eq('activo', true),
  ]);
  if (!perfil || perfil.rol === 'dev') return null;
  const usuario: SesionValidada['usuario'] = {
    id: perfil.id,
    username: perfil.username,
    rol: perfil.rol,
    esLider: !lider.error && lider.data?.es_lider === true,
    areasPermitidas: (permisos ?? []).map((p) => p.area_slug),
  };
  guardarSesion(clave, usuario, Date.now() + 3_600_000);
  return usuario;
}

function isStaticAsset(pathname: string): boolean {
  return /\.[a-zA-Z0-9]+$/.test(pathname);
}

// Postgres RLS is the real security boundary (see plan-auth-permisos-supabase.md,
// decision #6) — this middleware only decides what the UI renders/redirects to.
export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // Modo demo (solo `astro dev`, ver lib/demo/flag.ts): sin login, usuario de mentira con todas las áreas.
  if (DEMO_MODE) {
    if (pathname === '/login') return context.redirect('/');
    context.locals.usuario = { id: 'demo', username: 'demo', rol: 'dev', esLider: true, areasPermitidas: [...AREA_SLUGS] };
    return next();
  }

  if (PUBLIC_PATHS.has(pathname) || esPortalEmpleados(pathname) || isStaticAsset(pathname)) {
    return next();
  }

  const redirigirALogin = (extra = '') => context.redirect(`/login?redirect=${encodeURIComponent(`${pathname}${context.url.search}`)}${extra}`);

  // Supabase no contestó: no se sabe quién es, así que no se deja pasar, pero tampoco se lo manda al login como si no tuviera sesión.
  const baseSinRespuesta = async () => (pathname.startsWith('/api/') ? respuestaCaida(await comprobarBase()) : paginaCaida());

  // Memoria de 60 s por sesión (ver lib/sesion-cache.ts). Administración siempre valida contra Supabase.
  const esAdmin = pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin/');
  const clave = claveSesion(context.request.headers.get('Cookie'));
  let sesion = clave && !esAdmin ? leerSesion<SesionValidada>(clave) : undefined;

  if (!sesion) {
    let cookiesRenovadas = false;
    const supabase = createSupabaseServerClient(context, () => {
      cookiesRenovadas = true;
    });
    // getUser() re-validates the JWT against Supabase's Auth server rather
    // than trusting whatever the cookie says — required for a server-side
    // gate (getSession() would let a tampered/stale cookie through).
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (!user) return userError && (userError.name === 'AuthRetryableFetchError' || sinRespuesta(userError.status)) ? baseSinRespuesta() : redirigirALogin();
    // Cuenta suspendida desde Administración: el token puede seguir vigente un rato, así que se corta acá.
    if (user.banned_until && Date.parse(user.banned_until) > Date.now()) {
      await supabase.auth.signOut({ scope: 'local' });
      return redirigirALogin('&suspendida=1');
    }

    const [{ data: perfil, status: perfilStatus }, liderRes, { data: permisos, error: permisosError, status: permisosStatus }] = await Promise.all([
      supabase.from('perfiles').select('id, username, rol, sesion_max_minutos').eq('id', user.id).single(),
      // Aparte y tolerante: si todavía no se corrió el SQL (columna es_lider), no tiene que dejar a nadie afuera.
      supabase.from('perfiles').select('es_lider').eq('id', user.id).single(),
      supabase.from('permisos_modulo').select('area_slug').eq('user_id', user.id).eq('activo', true),
    ]);

    if ((!perfil && sinRespuesta(perfilStatus)) || (permisosError && sinRespuesta(permisosStatus))) return baseSinRespuesta();

    // Auth user with no matching perfiles row is a misconfigured account
    // (or Fase 1's first-run edge case) — treat exactly like "not logged in"
    // rather than letting pages render with a missing Astro.locals.usuario.
    if (!perfil) return context.redirect('/login');

    sesion = {
      sesionMaxMinutos: perfil.sesion_max_minutos,
      usuario: {
        id: perfil.id,
        username: perfil.username,
        rol: perfil.rol,
        esLider: !liderRes.error && liderRes.data?.es_lider === true,
        // dev manages every area's permissions from /admin/usuarios, so it
        // wouldn't make sense for that same account to be locked out of the
        // areas it administers — everyone else gets exactly what's toggled on.
        areasPermitidas: perfil.rol === 'dev' ? AREA_SLUGS : (permisos ?? []).map((p) => p.area_slug),
      },
    };

    // El token ya lo validó getUser(); acá solo se lee cuándo vence. Si en este pedido se renovó la sesión, o falló alguna
    // lectura, no se recuerda: el próximo pedido vuelve a validar.
    if (clave && !cookiesRenovadas && !liderRes.error && !permisosError) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.expires_at) guardarSesion(clave, sesion, data.session.expires_at * 1000);
    }
  }

  // Per-account auto-logout (set from /admin/usuarios). Enforced here
  // instead of via the Supabase JWT's own expiry, because the refresh
  // token would otherwise keep renewing the session forever — elapsed
  // time is measured from the login timestamp in its own cookie, which
  // silent token refreshes never touch, unlike the access token's `iat`.
  // Se controla en cada pedido, también cuando la sesión sale de la memoria.
  if (sesion.sesionMaxMinutos != null) {
    const startedAt = context.cookies.get(SESSION_STARTED_COOKIE)?.value;
    const startedAtMs = startedAt ? Date.parse(startedAt) : NaN;
    const elapsedMinutes = Number.isNaN(startedAtMs) ? Infinity : (Date.now() - startedAtMs) / 60_000;
    if (elapsedMinutes > sesion.sesionMaxMinutos) {
      olvidarSesion(clave);
      await createSupabaseServerClient(context).auth.signOut();
      context.cookies.delete(SESSION_STARTED_COOKIE, { path: '/' });
      return redirigirALogin('&expired=1');
    }
  }

  // Copia: lo que haga una página con locals no puede ensuciar la memoria compartida.
  context.locals.usuario = { ...sesion.usuario, areasPermitidas: [...sesion.usuario.areasPermitidas] };

  // "Ver como": un dev navega con los permisos de otra cuenta. Solo lectura: se rechaza todo lo que no sea leer.
  // En /api/admin/ver-como (entrar y salir) sigue siendo el dev.
  const vista = context.cookies.get(VER_COMO_COOKIE)?.value;
  if (vista && sesion.usuario.rol === 'dev' && pathname !== '/api/admin/ver-como') {
    const cuenta = await leerCuentaVista(vista);
    if (cuenta) {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(context.request.method)) {
        return jsonResponse({ ok: false, error: `Estás viendo como ${cuenta.username}: es solo lectura.` }, { status: 403 });
      }
      context.locals.usuario = { ...cuenta, areasPermitidas: [...cuenta.areasPermitidas] };
      context.locals.verComo = sesion.usuario.username;
    } else {
      context.cookies.delete(VER_COMO_COOKIE, { path: '/' });
    }
  }

  return next();
});
