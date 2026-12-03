import { describe, expect, it } from 'vitest';
import { proximoCierre, ultimoDiaDe } from './proximo-cierre';

describe('proximoCierre', () => {
  it('último día de cada mes', () => {
    expect(ultimoDiaDe('2026-12')).toBe('2026-12-31');
    expect(ultimoDiaDe('2026-11')).toBe('2026-11-30');
    expect(ultimoDiaDe('2027-02')).toBe('2027-02-28');
    expect(ultimoDiaDe('2028-02')).toBe('2028-02-29');
  });
  it('si el mes en curso ya tiene foto, pasa al siguiente', () => {
    expect(proximoCierre('2026-12', [])).toBe('2026-12-31');
    expect(proximoCierre('2026-12', ['2026-12'])).toBe('2027-01-31');
  });
});
