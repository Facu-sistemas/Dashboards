import { describe, expect, it } from 'vitest';
import { mesesCerrados } from './meses-cerrados';

describe('mesesCerrados', () => {
  it('en diciembre llega hasta noviembre, aun el último día', () => {
    expect(mesesCerrados(2026, '2026-12-30')).toBe(11);
    expect(mesesCerrados(2026, '2026-12-31')).toBe(11);
  });
  it('al cambiar el año, el anterior queda completo y el nuevo arranca sin meses', () => {
    expect(mesesCerrados(2026, '2027-01-01')).toBe(12);
    expect(mesesCerrados(2027, '2027-01-01')).toBe(0);
    expect(mesesCerrados(2027, '2026-12-30')).toBe(0);
  });
});
