import { describe, expect, it } from 'vitest';
import { esSemielaborado, sectorDeCategoria } from './productividad-puestos';

describe('categorías de productividad', () => {
  it('el producto terminado va a su sector', () => {
    expect(sectorDeCategoria('Sillon / Lean')).toBe('living');
    expect(sectorDeCategoria('Colchones / Espuma')).toBe('colchones');
  });

  it('los semielaborados no cuentan', () => {
    for (const c of ['PI', 'PI / Colchones Espuma', 'PI / Bases']) {
      expect(esSemielaborado(c)).toBe(true);
      expect(sectorDeCategoria(c)).toBeNull();
    }
  });

  it('el bloque de poliéster suma a Colchones y Espumado (lleva el tiempo del espumado)', () => {
    expect(esSemielaborado('PI / Block Espuma')).toBe(false);
    expect(sectorDeCategoria('PI / Block Espuma')).toBe('colchones');
  });
});
