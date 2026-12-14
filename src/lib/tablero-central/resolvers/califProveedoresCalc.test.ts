import { describe, expect, it } from 'vitest';
import { contarPorSemaforo, type ProveedorIndice } from './califProveedoresCalc';

const prov = (indice: number): ProveedorIndice => ({ proveedor: String(indice), lineas: 1, pctPlazo: 0, pctCantidad: 0, indice });

describe('contarPorSemaforo', () => {
  it('rojo < 70, amarillo de 70 a < 80, verde >= 80', () => {
    expect(contarPorSemaforo([0, 69.9, 70, 79.9, 80, 100].map(prov))).toEqual({ rojo: 2, amarillo: 2, verde: 2 });
  });
});
