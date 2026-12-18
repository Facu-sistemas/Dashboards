/**
 * Cliente de Supabase de mentira para el modo demo. Cualquier cadena de consulta
 * (.from().select().eq().order()...) devuelve listas vacías sin error, y la sesión es la del usuario demo.
 * No escribe en ningún lado.
 */
export const DEMO_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'demo@fronteraliving.local',
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-01-01T00:00:00Z',
};

const VACIO = { data: [] as unknown[], error: null, count: 0 };
const UNO = { data: null, error: null };

function cadena(resultado: object): unknown {
  const base = function () {};
  return new Proxy(base, {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(resultado).then(res, rej);
      if (prop === 'single' || prop === 'maybeSingle') return () => cadena(UNO);
      if (prop === Symbol.toPrimitive) return () => '';
      return () => cadena(resultado);
    },
    apply() {
      return cadena(resultado);
    },
  });
}

const auth = {
  getUser: async () => ({ data: { user: DEMO_USER }, error: null }),
  getSession: async () => ({ data: { session: { user: DEMO_USER, expires_at: Math.floor(Date.now() / 1000) + 86400, access_token: 'demo' } }, error: null }),
  signInWithPassword: async () => ({ data: { user: DEMO_USER, session: null }, error: null }),
  signOut: async () => ({ error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
};

export function createFakeSupabase(): any {
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'auth') return auth;
        if (prop === 'storage') return { from: () => cadena(VACIO) };
        return () => cadena(VACIO); // from(), rpc(), channel()...
      },
    }
  );
}
