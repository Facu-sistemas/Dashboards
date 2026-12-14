import { describe, expect, it } from 'vitest';
import { ponderado } from './s5-calc';

describe('ponderado', () => {
  it('equivale a puntos obtenidos / posibles: 49 de 125 y 77 de 130 dan 126 de 255', () => {
    expect(ponderado([[39.2, 25], [(77 / 130) * 100, 26]])).toBeCloseTo((126 / 255) * 100, 6);
  });
  it('ignora las áreas sin dato', () => {
    expect(ponderado([[null, 10], [80, 5]])).toBe(80);
    expect(ponderado([])).toBeNull();
  });
});
