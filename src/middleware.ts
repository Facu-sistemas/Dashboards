import { defineMiddleware } from 'astro:middleware';
import { createSupabaseServerClient } from './lib/supabase/server';
import { AREA_SLUGS } from './lib/areas.config';
import { SESSION_STARTED_COOKIE } from './lib/auth-constants';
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
    } = await supabase.auth.getUser();
    if (!user) return redirigirALogin();

    const [{ data: perfil }, liderRes, { data: permisos, error: permisosError }] = await Promise.all([
      supabase.from('perfiles').select('id, username, rol, sesion_max_minutos').eq('id', user.id).single(),
      // Aparte y tolerante: si todavía no se corrió el SQL (columna es_lider), no tiene que dejar a nadie afuera.
      supabase.from('perfiles').select('es_lider').eq('id', user.id).single(),
      supabase.from('permisos_modulo').select('area_slug').eq('user_id', user.id).eq('activo', true),
    ]);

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

  return next();
});
