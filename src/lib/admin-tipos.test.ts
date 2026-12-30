import { describe, expect, it } from 'vitest';
import { cartelVigente, conectado, estadoCron, haceCuanto, inactiva, ultimaActividad, ultimaPrevista, type CorridaCron } from './admin-tipos';

const T = Date.parse('2026-12-29T15:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const corrida = (inicio: string, extra: Partial<CorridaCron> = {}): CorridaCron => ({ cron: 'x', inicio, fin: inicio, ok: true, detalle: '', ...extra });

describe('actividad', () => {
  it('toma lo más nuevo entre ingreso y pantalla abierta', () => {
    expect(ultimaActividad(iso(T - 1000), iso(T))).toBe(iso(T));
    expect(ultimaActividad(iso(T), null)).toBe(iso(T));
    expect(ultimaActividad(null, null)).toBeNull();
  });
  it('inactiva: nunca entró o más de 30 días', () => {
    expect(inactiva(null, T)).toBe(true);
    expect(inactiva(iso(T - 31 * 86_400_000), T)).toBe(true);
    expect(inactiva(iso(T - 29 * 86_400_000), T)).toBe(false);
  });
  it('conectado hasta 5 minutos', () => {
    expect(conectado(iso(T - 4 * 60_000), T)).toBe(true);
    expect(conectado(iso(T - 6 * 60_000), T)).toBe(false);
  });
  it('hace cuánto', () => {
    expect(haceCuanto(iso(T - 30_000), T)).toBe('recién');
    expect(haceCuanto(iso(T - 2 * 3_600_000), T)).toBe('hace 2 h');
    expect(haceCuanto(iso(T - 86_400_000), T)).toBe('hace 1 día');
  });
});

describe('cartel', () => {
  const c = { texto: 'hola', tono: 'info' as const, id: '1', hasta: iso(T) };
  it('vence', () => {
    expect(cartelVigente(c, T - 1)).toBe(c);
    expect(cartelVigente(c, T)).toBeNull();
    expect(cartelVigente({ ...c, hasta: null }, T)).not.toBeNull();
  });
});

describe('estado de los crons', () => {
  it('última hora prevista', () => {
    expect(iso(ultimaPrevista('0 2 * * *', T))).toBe('2026-12-29T02:00:00.000Z');
    expect(iso(ultimaPrevista('0 20 * * *', T))).toBe('2026-12-28T20:00:00.000Z');
  });
  it('ok, error y sin datos', () => {
    expect(estadoCron('x', ['0 2 * * *'], [corrida('2026-12-29T02:20:00Z')], T).estado).toBe('ok');
    expect(estadoCron('x', ['0 2 * * *'], [corrida('2026-12-29T02:20:00Z', { ok: false })], T).estado).toBe('error');
    expect(estadoCron('x', ['0 2 * * *'], [], T).estado).toBe('sin-datos');
  });
  it('atrasado solo después de la tolerancia', () => {
    const ayer = [corrida('2026-12-28T02:00:00Z')];
    expect(estadoCron('x', ['0 2 * * *'], ayer, T).estado).toBe('atrasado');
    expect(estadoCron('x', ['0 2 * * *'], ayer, Date.parse('2026-12-29T02:30:00Z')).estado).toBe('ok');
  });
  it('con dos horarios mira el más reciente', () => {
    expect(estadoCron('x', ['0 10 * * *', '15 2 * * *'], [corrida('2026-12-29T02:15:00Z')], T).estado).toBe('atrasado');
  });
  it('sin fin: corriendo o cortado', () => {
    const c = [corrida('2026-12-29T14:59:30Z', { fin: null, ok: null })];
    expect(estadoCron('x', ['0 2 * * *'], c, T).estado).toBe('corriendo');
    expect(estadoCron('x', ['0 2 * * *'], c, T + 600_000).estado).toBe('cortado');
  });
});
