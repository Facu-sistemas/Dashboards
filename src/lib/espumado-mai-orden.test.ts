import { describe, expect, it } from 'vitest';
import { compararMedida, type Sku } from './espumado-mai';

const f = (i: number, c: string, m: string) => ({ i, x: { c, m, kg: 0, ideal: 0 } as Sku });

describe('orden de la planilla de espumado', () => {
  it('por medida de menor a mayor (188 x 276 antes que 198 x 276) y cilindros al final', () => {
    const filas = [
      f(0, 'CILINDRO (BLANCO)', '1,80 diam.'),
      f(1, '24 CELESTE', '198 x 356'),
      f(2, '24 CELESTE', '198 x 316'),
      f(3, '28 VERDE (B)', '198 x 276'),
      f(4, '24 CELESTE', '188 x 312'),
      f(5, '20 BLANCO (V)', '188 x 296'),
      f(6, '15 AMARILLO', '188 x 276'),
      f(7, '26 SOFT - AZUL HIPER', '188 x 276'),
    ];
    expect(filas.sort(compararMedida).map((r) => r.x.m)).toEqual([
      '188 x 276', '188 x 276', '198 x 276', '188 x 296', '188 x 312', '198 x 316', '198 x 356', '1,80 diam.',
    ]);
  });

  it('dentro de la misma medida respeta el orden de la tabla (no lo corta un pedido nuevo)', () => {
    const filas = [f(9, 'B', '188 x 276'), f(2, 'A', '188 x 276')];
    expect(filas.sort(compararMedida).map((r) => r.i)).toEqual([2, 9]);
  });
});
