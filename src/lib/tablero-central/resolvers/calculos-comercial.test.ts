import { describe, expect, it } from 'vitest';
import { difAbsolutaPorCategoria, objetivoProrrateado, razon, totalEquivalente } from './calculos-comercial';

describe('calculos comerciales', () => {
  it('total equivalente', () => {
    expect(totalEquivalente(100, 30, 3)).toBe(110);
    expect(totalEquivalente(100, 30, 3, 110, 55)).toBe(112);
  });
  it('razon', () => {
    expect(razon(10, 4)).toBe(2.5);
    expect(razon(10, 0)).toBeNull();
  });
  it('objetivo prorrateado', () => {
    expect(objetivoProrrateado(200, 10, 20)).toBe(100);
    expect(objetivoProrrateado(200, 0, 0)).toBe(0);
  });
  it('dif absoluta por categoria', () => {
    expect(difAbsolutaPorCategoria([-5, 3, 0])).toBe(8);
  });
});
