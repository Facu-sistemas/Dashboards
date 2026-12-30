import { beforeEach, describe, expect, it, vi } from 'vitest';

// Supabase simulado: `sesion` es quien entró; `cuentas` lo que hay en la base.
const estado = vi.hoisted(() => ({
  user: { id: 'dev' } as { id: string; banned_until?: string } | null,
  errorAuth: null as { name: string; status?: number } | null,
  statusTabla: 200,
  cuentas: {} as Record<string, { id: string; username: string; rol: string; es_lider: boolean; areas: string[] }>,
}));

vi.mock('astro:middleware', () => ({ defineMiddleware: (fn: unknown) => fn }));
function cliente() {
  return {
    auth: {
      getUser: async () => ({ data: { user: estado.user }, error: estado.errorAuth }),
      getSession: async () => ({ data: { session: null } }),
      signOut: vi.fn(async () => ({})),
    },
    from: (tabla: string) => {
      let id = '';
      const roto = () => estado.statusTabla >= 500 || estado.statusTabla === 0;
      const fila = () => (roto() ? { data: null, error: {}, status: estado.statusTabla } : { data: estado.cuentas[id] ?? null, error: null, status: 200 });
      const c = {
        select: () => c,
        eq: (col: string, v: string) => {
          if (col === 'id' || col === 'user_id') id = v;
          return c;
        },
        single: async () => fila(),
        maybeSingle: async () => fila(),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabla === 'permisos_modulo' ? (estado.cuentas[id]?.areas ?? []).map((a) => ({ area_slug: a })) : [], error: null }).then(ok),
      };
      return c;
    },
  };
}
vi.mock('./lib/supabase/server', () => ({ createSupabaseServerClient: () => cliente() }));
vi.mock('./lib/supabase/admin', () => ({ getSupabaseAdminClient: () => cliente() }));

vi.mock('./lib/supabase/salud-base', async (original) => ({ ...(await original<object>()), comprobarBase: async () => ({ ok: false, motivo: 'Error 503' }) }));

import { onRequest } from './middleware';

async function pedir(ruta: string, { method = 'GET', verComo }: { method?: string; verComo?: string } = {}) {
  const url = new URL(ruta, 'https://interno.test');
  const borradas: string[] = [];
  const context = {
    url,
    request: new Request(url, { method }),
    locals: {} as App.Locals,
    cookies: { get: (n: string) => (n === 'ver_como' && verComo ? { value: verComo } : undefined), delete: (n: string) => borradas.push(n), set: () => {} },
    redirect: (a: string) => new Response(null, { status: 302, headers: { Location: a } }),
  };
  const res = (await (onRequest as unknown as (c: unknown, n: () => Promise<Response>) => Promise<Response>)(context, async () => new Response('ok')))!;
  return { res, locals: context.locals, borradas };
}

beforeEach(() => {
  estado.user = { id: 'dev' };
  estado.errorAuth = null;
  estado.statusTabla = 200;
  estado.cuentas = {
    dev: { id: 'dev', username: 'sistemas', rol: 'dev', es_lider: false, areas: [] },
    dev2: { id: 'dev2', username: 'otro-dev', rol: 'dev', es_lider: false, areas: [] },
    alm: { id: 'alm', username: 'almacen', rol: 'usuario', es_lider: false, areas: ['almacen'] },
    rrhh: { id: 'rrhh', username: 'rrhh', rol: 'usuario', es_lider: true, areas: ['rrhh'] },
  };
});

describe('ver como', () => {
  it('el dev navega con los permisos de la otra cuenta', async () => {
    const { locals } = await pedir('/', { verComo: 'alm' });
    expect(locals.usuario).toMatchObject({ username: 'almacen', rol: 'usuario', areasPermitidas: ['almacen'] });
    expect(locals.verComo).toBe('sistemas');
  });
  it('no deja escribir nada', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect((await pedir('/api/dotacion', { method, verComo: 'alm' })).res.status).toBe(403);
      expect((await pedir('/api/admin/usuarios', { method, verComo: 'alm' })).res.status).toBe(403);
    }
  });
  it('para salir sigue siendo el dev', async () => {
    const { res, locals } = await pedir('/api/admin/ver-como', { method: 'DELETE', verComo: 'alm' });
    expect(res.status).toBe(200);
    expect(locals.usuario?.rol).toBe('dev');
  });
  it('una cuenta común no gana nada poniendo la cookie a mano', async () => {
    estado.user = { id: 'alm' };
    const { res, locals } = await pedir('/', { method: 'POST', verComo: 'rrhh' });
    expect(res.status).toBe(200);
    expect(locals.usuario?.username).toBe('almacen');
    expect(locals.verComo).toBeUndefined();
  });
  it('no se puede ver como otro dev ni como una cuenta borrada: se limpia la cookie', async () => {
    for (const verComo of ['dev2', 'no-existe']) {
      const { locals, borradas } = await pedir('/', { verComo });
      expect(locals.usuario?.username).toBe('sistemas');
      expect(borradas).toContain('ver_como');
    }
  });
});

describe('cuenta suspendida', () => {
  it('vuelve al login aunque el token siga vigente', async () => {
    estado.user = { id: 'alm', banned_until: '2126-01-01T00:00:00Z' };
    const { res } = await pedir('/almacen/historial');
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('suspendida=1');
  });
  it('una suspensión vencida no bloquea', async () => {
    estado.user = { id: 'alm', banned_until: '2020-01-01T00:00:00Z' };
    expect((await pedir('/')).res.status).toBe(200);
  });
});

describe('la base no responde', () => {
  it('muestra el aviso en vez de mandar al login, y no deja pasar', async () => {
    estado.user = null;
    estado.errorAuth = { name: 'AuthRetryableFetchError', status: 0 };
    const pagina = await pedir('/almacen/historial');
    expect(pagina.res.status).toBe(503);
    expect(await pagina.res.text()).toContain('La base de datos no responde');
    expect(pagina.locals.usuario).toBeUndefined();
    const api = await pedir('/api/latido', { method: 'POST' });
    expect(api.res.status).toBe(503);
    expect(await api.res.json()).toMatchObject({ ok: false, baseCaida: true });
  });
  it('también si falla al leer el perfil', async () => {
    estado.statusTabla = 0;
    expect((await pedir('/')).res.status).toBe(503);
  });
  it('sin sesión sigue yendo al login', async () => {
    estado.user = null;
    estado.errorAuth = { name: 'AuthSessionMissingError', status: 400 };
    expect((await pedir('/')).res.headers.get('Location')).toContain('/login');
  });
});
