import { describe, expect, it } from 'vitest';
import { difAbsolutaPorCategoria, indiceMixConstante, objetivoProrrateado, razon, totalEquivalente } from './calculos-comercial';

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
  it('índice a mix constante: el ejemplo de octubre 2026 de Gerencia', () => {
    const octubre = [
      { nombre: 'sillones', plan: 1000, objetivoPesos: 500_750_100, ticketReal: 553_380 },
      { nombre: 'colchones', plan: 9000, objetivoPesos: 1_517_041_800, ticketReal: 179_947 },
      { nombre: 'block', plan: 2644, objetivoPesos: 21_449_450, ticketReal: 10_862 },
      { nombre: 'reventa', plan: 500, objetivoPesos: 25_776_500, ticketReal: 32_771 },
    ];
    const r = indiceMixConstante(octubre);
    expect(r.objetivo).toBe(2_065_017_850);
    expect(r.real).toBe(2_218_007_628);
    expect(r.indice! * 100).toBeCloseTo(107.41, 2);
  });
  it('índice a mix constante: una categoría sin ventas no cuenta de ningún lado', () => {
    const r = indiceMixConstante([
      { nombre: 'a', plan: 10, objetivoPesos: 1000, ticketReal: 110 },
      { nombre: 'b', plan: 10, objetivoPesos: 1000, ticketReal: null },
    ]);
    expect(r.indice).toBeCloseTo(1.1);
    expect(r.afuera).toEqual(['b']);
    expect(indiceMixConstante([]).indice).toBeNull();
  });
  it('dif absoluta por categoria', () => {
    expect(difAbsolutaPorCategoria([-5, 3, 0])).toBe(8);
  });
});
