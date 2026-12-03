import { describe, expect, it } from 'vitest';
import { estadoDe } from './semaforo';

describe('estadoDe', () => {
  const mas = { direccion: '+' as const, tolerancia: 0.05 };
  const menos = { direccion: '-' as const, tolerancia: 0.1 };
  it('más es mejor', () => {
    expect(estadoDe(mas, 100, 100)).toBe('verde');
    expect(estadoDe(mas, 96, 100)).toBe('amarillo');
    expect(estadoDe(mas, 90, 100)).toBe('rojo');
  });
  it('menos es mejor', () => {
    expect(estadoDe(menos, 3, 3)).toBe('verde');
    expect(estadoDe(menos, 3.2, 3)).toBe('amarillo');
    expect(estadoDe(menos, 4, 3)).toBe('rojo');
  });
  it('sin valor', () => {
    expect(estadoDe(mas, null, 100)).toBe('sin-dato');
    expect(estadoDe(mas, NaN, 100)).toBe('sin-dato');
  });
});
