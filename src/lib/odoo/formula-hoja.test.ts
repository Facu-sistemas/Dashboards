import { describe, expect, it } from 'vitest';
import { valorDeCelda } from './formula-hoja';

const HOJAS: Record<string, Record<string, string>> = {
  'Gerencia General': { C26: '505.050505050505', L6: '500', C6: '10', D6: '20' },
  'Facturacion($)': {
    C29: '198000',
    C22: "=C29*'Gerencia General'!C26",
    C21: '39000000',
    C18: '=C21+C22',
    L7: '25776481.05',
    L14: "=L7/'Gerencia General'!L6",
    O7: "=SUM('Gerencia General'!C6:D6; 5)",
    P1: '=(2+$C$21/1000000)*-1',
    P2: '=C21/Z99',
    P3: '=P3+1',
    P4: '=IF(C21>0,1,0)',
  },
};
const v = (c: string) => valorDeCelda('Facturacion($)', c, (h, x) => HOJAS[h]?.[x], (raw) => Number(raw ?? 0));

describe('valorDeCelda', () => {
  it('números y fórmulas encadenadas entre hojas', () => {
    expect(v('C21')).toBe(39_000_000);
    expect(v('C22')).toBeCloseTo(100_000_000, 0);
    expect(v('C18')).toBeCloseTo(139_000_000, 0);
    expect(v('L14')).toBeCloseTo(51_552.96, 2);
  });
  it('SUM, paréntesis, signo y referencias absolutas', () => {
    expect(v('O7')).toBe(35);
    expect(v('P1')).toBe(-41);
  });
  it('lo que no se puede evaluar es null', () => {
    expect(v('P2')).toBeNull();
    expect(v('P3')).toBeNull();
    expect(v('P4')).toBeNull();
  });
});
