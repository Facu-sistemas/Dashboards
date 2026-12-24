import { describe, expect, it } from 'vitest';
import { BASE_SIN_PEDIDO, objetivoSinPedido } from './stock-sin-pedido-objetivo';

describe('objetivoSinPedido', () => {
  it('2026 es la línea base', () => expect(objetivoSinPedido('2026-03')).toBe(BASE_SIN_PEDIDO));
  it('baja en 12 pasos iguales y termina en cero', () => {
    expect(objetivoSinPedido('2027-01')).toBe(195_800_000);
    expect(objetivoSinPedido('2027-06')).toBe(106_800_000);
    expect(objetivoSinPedido('2027-12')).toBe(0);
    expect(objetivoSinPedido('2028-01')).toBe(0);
  });
});
