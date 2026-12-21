import { describe, expect, it } from 'vitest';
import { periodBounds } from './date';

describe('periodBounds: trimestre y acumulado', () => {
  it('trimestre: el del mes del ancla', () => {
    expect(periodBounds('quarter', '2026-12-15')).toEqual({ start: '2026-10-01', endExclusive: '2027-01-01' });
    expect(periodBounds('quarter', '2026-01-01')).toEqual({ start: '2026-01-01', endExclusive: '2026-04-01' });
    expect(periodBounds('quarter', '2026-06-30')).toEqual({ start: '2026-04-01', endExclusive: '2026-07-01' });
  });
  it('acumulado: de enero al fin del mes del ancla', () => {
    expect(periodBounds('ytd', '2026-12-21')).toEqual({ start: '2026-01-01', endExclusive: '2027-01-01' });
    expect(periodBounds('ytd', '2026-03-10')).toEqual({ start: '2026-01-01', endExclusive: '2026-04-01' });
  });
});
