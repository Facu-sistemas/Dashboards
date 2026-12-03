import { describe, expect, it } from 'vitest';
import { esUltimoDiaDelMes } from '@/lib/calidad-sgc-mes';

describe('último día del mes (cierre del tablero central)', () => {
  it('detecta 28, 29, 30 y 31', () => {
    expect(esUltimoDiaDelMes('2027-02-28')).toBe(true);
    expect(esUltimoDiaDelMes('2028-02-29')).toBe(true);
    expect(esUltimoDiaDelMes('2026-11-30')).toBe(true);
    expect(esUltimoDiaDelMes('2026-12-31')).toBe(true);
  });
  it('no cierra los demás días', () => {
    expect(esUltimoDiaDelMes('2027-02-27')).toBe(false);
    expect(esUltimoDiaDelMes('2026-11-29')).toBe(false);
    expect(esUltimoDiaDelMes('2026-12-30')).toBe(false);
  });
});
