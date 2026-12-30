import { beforeEach, describe, expect, it, vi } from 'vitest';
import { estadoVacio, type EstadoDotacion } from '@/lib/dotacion';

type Fila = Record<string, unknown>;
const base: { tablas: Record<string, Fila[] | undefined>; reloj: number } = { tablas: {}, reloj: 0 };
const CLAVE_DE: Record<string, string> = { dotacion_dias: 'dia', dotacion_estado: 'clave' };

/** Supabase de mentira: lo justo para select/insert/update con filtros sobre las dos tablas. */
function consulta(tabla: string) {
  let op: 'select' | 'insert' | 'update' = 'select';
  let datos: Fila = {};
  const filtros: ((f: Fila) => boolean)[] = [];
  let desc = false;
  const correr = () => {
    const filas = base.tablas[tabla];
    if (!filas) return { data: null, error: { code: 'PGRST205', message: 'no existe' } };
    if (op === 'insert') {
      const k = CLAVE_DE[tabla]!;
      if (filas.some((f) => f[k] === datos[k])) return { data: null, error: { code: '23505', message: 'duplicada' } };
      const nueva = { updated_at: `defecto-${++base.reloj}`, ...datos };
      filas.push(nueva);
      return { data: nueva, error: null };
    }
    let r = filas.filter((f) => filtros.every((x) => x(f)));
    if (op === 'update') for (const f of r) Object.assign(f, datos);
    if (desc) r = [...r].sort((a, b) => String(b.dia).localeCompare(String(a.dia)));
    return { data: r[0] ?? null, error: null };
  };
  const q = {
    select: () => q,
    insert: (d: Fila) => ((op = 'insert'), (datos = d), q),
    update: (d: Fila) => ((op = 'update'), (datos = d), q),
    eq: (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q),
    lte: (c: string, v: string) => (filtros.push((f) => String(f[c]) <= v), q),
    match: (m: Fila) => (filtros.push((f) => Object.entries(m).every(([c, v]) => f[c] === v)), q),
    order: () => ((desc = true), q),
    limit: () => q,
    maybeSingle: async () => correr(),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(correr()).then(ok),
  };
  return q;
}
vi.mock('./admin', () => ({ getSupabaseAdminClient: () => ({ from: consulta }) }));
vi.mock('@/lib/odoo/oee', () => ({ getArgentinaTodayIso: () => '2026-12-30' }));

import { guardarEstadoDotacion, leerEstadoDotacion } from './dotacion';

const con = (id: number): EstadoDotacion => ({ ...estadoVacio(), asig: { 'lv3-1': id } });
const titular = async (dia: string) => (await leerEstadoDotacion(dia)).estado.asig['lv3-1'];
async function guardar(dia: string, id: number) {
  const { actualizado } = await leerEstadoDotacion(dia);
  return guardarEstadoDotacion(dia, con(id), 'maxi', actualizado);
}

describe('dotación día por día', () => {
  let n = 0;
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(Date.UTC(2026, 11, 30, 12, 0, ++n)) });
    base.tablas = { dotacion_dias: [], dotacion_estado: [{ clave: 'lineas_y_dotacion', valor: con(1), updated_at: 'viejo' }] };
  });

  it('lo de hoy vale para los días que siguen y no toca los anteriores', async () => {
    await guardar('2026-12-30', 2);
    expect(await titular('2026-12-29')).toBe(1);
    expect(await titular('2026-12-30')).toBe(2);
    expect(await titular('2027-01-05')).toBe(2);
  });

  it('cada día conserva lo suyo', async () => {
    await guardar('2026-12-30', 2);
    await guardar('2026-12-31', 3);
    vi.setSystemTime(Date.now() + 1000);
    await guardar('2026-12-30', 4);
    expect([await titular('2026-12-30'), await titular('2026-12-31'), await titular('2027-01-02')]).toEqual([4, 3, 3]);
  });

  it('corregir un día pasado cambia solo ese día', async () => {
    await guardar('2026-12-28', 9);
    expect([await titular('2026-12-27'), await titular('2026-12-28'), await titular('2026-12-29'), await titular('2026-12-30')]).toEqual([1, 9, 1, 1]);
  });

  it('si otra persona guardó en el medio avisa y no escribe', async () => {
    const { actualizado } = await leerEstadoDotacion('2026-12-30');
    await guardar('2026-12-30', 2);
    expect(await guardarEstadoDotacion('2026-12-30', con(7), 'otro', actualizado)).toEqual({ conflicto: true });
    expect(await titular('2026-12-30')).toBe(2);
  });

  it('la marca que devuelve el guardado sirve para el siguiente', async () => {
    const r = await guardar('2026-12-30', 2);
    expect(r.conflicto).toBe(false);
    vi.setSystemTime(Date.now() + 1000);
    expect((await guardarEstadoDotacion('2026-12-30', con(5), 'maxi', r.conflicto ? null : r.actualizado)).conflicto).toBe(false);
    expect(await titular('2026-12-30')).toBe(5);
  });

  it('sin la tabla de días sigue guardando como antes', async () => {
    base.tablas.dotacion_dias = undefined;
    expect((await guardar('2026-12-30', 2)).conflicto).toBe(false);
    const r = await leerEstadoDotacion('2026-12-20');
    expect([r.porDia, r.disponible, r.estado.asig['lv3-1']]).toEqual([false, true, 2]);
  });
});
