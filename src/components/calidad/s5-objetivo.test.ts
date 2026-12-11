import { describe, expect, it } from 'vitest';
import { objetivo5sDelMes } from './s5-calc';

describe('objetivo5sDelMes', () => {
  it('escalonado: 65% hasta enero 2027, 75% feb, 85% mar y 90% desde abril', () => {
    expect(objetivo5sDelMes('2026-12')).toBe(65);
    expect(objetivo5sDelMes('2027-01')).toBe(65);
    expect(objetivo5sDelMes('2027-02')).toBe(75);
    expect(objetivo5sDelMes('2027-03')).toBe(85);
    expect(objetivo5sDelMes('2027-04')).toBe(90);
    expect(objetivo5sDelMes('2028-01')).toBe(90);
  });
});
