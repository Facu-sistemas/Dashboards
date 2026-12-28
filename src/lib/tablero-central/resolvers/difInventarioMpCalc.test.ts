import { describe, expect, it } from 'vitest';
import { desvioAcumuladoMp } from './difInventarioMpCalc';

describe('desvioAcumuladoMp', () => {
  const filas = [
    { mes: 0, p: 10, n: -30 },
    { mes: 1, p: 5, n: -5 },
    { mes: 2, p: 0, n: -100 },
  ];

  it('suma ajustes y consumo de enero al mes pedido y promedia los objetivos', () => {
    const r = desvioAcumuladoMp(filas, [500, 500, 1000], [2, 3, 4], 1);
    expect(r).toEqual({ neto: -20, base: 1000, pct: -2, objetivo: 2.5 });
  });

  it('sin consumo no hay porcentaje, y sin objetivos cargados no hay objetivo', () => {
    const r = desvioAcumuladoMp(filas, [0, 0], [null, null], 1);
    expect(r.pct).toBeNull();
    expect(r.objetivo).toBeUndefined();
  });
});
