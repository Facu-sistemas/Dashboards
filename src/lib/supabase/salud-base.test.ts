import { beforeEach, describe, expect, it, vi } from 'vitest';

const respuestas = vi.hoisted(() => ({ cola: [] as { status: number; error: unknown }[], rpc: [] as unknown[] }));
vi.mock('./admin', () => ({
  getSupabaseAdminClient: () => ({
    from: () => ({ select: () => ({ limit: () => ({ retry: () => ({ abortSignal: async () => respuestas.cola.shift() }) }) }) }),
    rpc: async (_: string, args: unknown) => (respuestas.rpc.push(args), { error: null }),
  }),
}));

const BIEN = { status: 200, error: null };
const COLGADA = { status: 0, error: { message: 'TimeoutError' } };

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  respuestas.cola = [];
  respuestas.rpc = [];
});

async function comprobar() {
  const { comprobarBase } = await import('./salud-base');
  const p = comprobarBase();
  await vi.advanceTimersByTimeAsync(3_500);
  return p;
}

describe('comprobarBase', () => {
  it('responde', async () => {
    respuestas.cola = [BIEN];
    expect((await comprobar()).ok).toBe(true);
  });
  it('un solo tropiezo no es un corte', async () => {
    respuestas.cola = [COLGADA, BIEN];
    expect((await comprobar()).ok).toBe(true);
  });
  it('dos seguidos sí', async () => {
    respuestas.cola = [COLGADA, { status: 503, error: {} }];
    expect(await comprobar()).toEqual({ ok: false, motivo: 'Error 503' });
  });
  it('un error de la consulta no es un corte: la base contestó', async () => {
    respuestas.cola = [{ status: 404, error: { code: 'PGRST205' } }];
    expect((await comprobar()).ok).toBe(true);
  });
});

describe('registrarCorte', () => {
  it('anota lo válido y descarta lo que no cierra', async () => {
    vi.setSystemTime('2026-12-30T12:00:00Z');
    const { registrarCorte } = await import('./salud-base');
    const m = { motivo: 'x' };
    await registrarCorte({ desde: '2026-12-30T11:00:00Z', hasta: '2026-12-30T11:04:00Z', ...m });
    await registrarCorte({ desde: '2026-12-30T11:04:00Z', hasta: '2026-12-30T11:00:00Z', ...m });
    await registrarCorte({ desde: '2026-12-30T11:00:00Z', hasta: '2026-12-31T11:00:00Z', ...m });
    await registrarCorte({ desde: '2026-12-01T11:00:00Z', hasta: '2026-12-30T11:00:00Z', ...m });
    expect(respuestas.rpc).toHaveLength(1);
  });
});
