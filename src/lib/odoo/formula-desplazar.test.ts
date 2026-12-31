import { describe, expect, it } from 'vitest';
import { desplazarFormula } from './formula-desplazar';

const propia = (h: string | null) => h === null || h === '2026';
const insertar17 = { dimension: 'ROW', indice: 16, cantidad: 1 } as const; // una fila nueva en la 17

describe('desplazarFormula', () => {
  it('insertar una fila corre lo que está debajo y deja lo de arriba (caso del tablero de objetivos)', () => {
    expect(desplazarFormula('=C25*C3', insertar17, propia)).toBe('=C26*C3');
    expect(desplazarFormula('=C17+C16', insertar17, propia)).toBe('=C18+C16');
    expect(desplazarFormula('=SUM(C21:N21)', insertar17, propia)).toBe('=SUM(C22:N22)');
  });
  it('un rango que contiene la fila nueva se agranda', () => {
    expect(desplazarFormula('=SUM(C10:C20)', insertar17, propia)).toBe('=SUM(C10:C21)');
  });
  it('respeta $, otras hojas, textos y nombres de función', () => {
    expect(desplazarFormula("=$C$25+'2026'!C25+'2027'!C25", insertar17, propia)).toBe("=$C$26+'2026'!C26+'2027'!C25");
    expect(desplazarFormula('=IF(C25>0,"C25",LOG10(C25))', insertar17, propia)).toBe('=IF(C26>0,"C25",LOG10(C26))');
    expect(desplazarFormula('=-1.5*C25/3.4', insertar17, propia)).toBe('=-1.5*C26/3.4');
  });
  it('lo que no es fórmula no cambia', () => {
    expect(desplazarFormula('C25', insertar17, propia)).toBe('C25');
  });
  it('borrar una fila: corre lo de abajo, rompe la referencia directa y achica el rango', () => {
    const borrar17 = { dimension: 'ROW', indice: 16, cantidad: -1 } as const;
    expect(desplazarFormula('=C25+C16', borrar17, propia)).toBe('=C24+C16');
    expect(desplazarFormula('=C17*2', borrar17, propia)).toBe('=#REF!*2');
    expect(desplazarFormula('=SUM(C17:C20)', borrar17, propia)).toBe('=SUM(C17:C19)');
    expect(desplazarFormula('=SUM(C10:C17)', borrar17, propia)).toBe('=SUM(C10:C16)');
  });
  it('columnas', () => {
    expect(desplazarFormula('=SUM(C3:Z3)+B3', { dimension: 'COL', indice: 2, cantidad: 1 }, propia)).toBe('=SUM(D3:AA3)+B3');
  });
});
