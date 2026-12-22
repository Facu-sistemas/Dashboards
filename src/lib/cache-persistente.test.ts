import { describe, expect, it } from 'vitest';
import { mesEstable } from './cache-persistente';

describe('mesEstable', () => {
  it('el mes en curso y los futuros nunca son estables', () => {
    expect(mesEstable('2026-12', '2026-12-22')).toBe(false);
    expect(mesEstable('2027-01', '2026-12-22')).toBe(false);
  });
  it('el mes anterior es estable recién después del día 15', () => {
    expect(mesEstable('2026-11', '2026-12-10')).toBe(false);
    expect(mesEstable('2026-11', '2026-12-15')).toBe(false);
    expect(mesEstable('2026-11', '2026-12-16')).toBe(true);
  });
  it('los meses más viejos son estables siempre', () => {
    expect(mesEstable('2026-10', '2026-12-01')).toBe(true);
  });
  it('cruza de año: diciembre es el mes anterior en enero', () => {
    expect(mesEstable('2026-12', '2027-01-05')).toBe(false);
    expect(mesEstable('2026-12', '2027-01-20')).toBe(true);
    expect(mesEstable('2026-11', '2027-01-05')).toBe(true);
  });
});
