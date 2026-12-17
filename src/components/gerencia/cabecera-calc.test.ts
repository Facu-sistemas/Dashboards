import { describe, expect, it } from 'vitest';
import { resumenCabecera } from './cabecera-calc';

const calendario = { diasTranscurridos: [20, 20, 10, 0], diasTotal: [20, 20, 20, 20] };
const serie = { real: [100, 80, 60, 0], objetivo: [100, 100, 100, 100] };

describe('resumenCabecera', () => {
  it('prorratea el mes en curso y deja sin dato el que no empezó', () => {
    const { meses } = resumenCabecera(calendario, 4, [2], serie, []);
    expect(meses.slice(0, 5).map((m) => m.pct)).toEqual([100, 80, 120, null, null]);
    expect(meses.map((m) => m.enCurso).indexOf(true)).toBe(2);
  });

  it('acumula desde enero hasta el último mes elegido', () => {
    const { acumulado } = resumenCabecera(calendario, 4, [0, 1], serie, [{ label: 'x', ...serie }]);
    expect(acumulado.hasta).toBe(1);
    expect(acumulado.pct).toBe(90);
    expect(acumulado.detalle).toEqual([{ label: 'x', pct: 90 }]);
  });

  it('sin objetivo no inventa un porcentaje', () => {
    expect(resumenCabecera(calendario, 4, [0], { real: serie.real, objetivo: [] }, []).acumulado.pct).toBeNull();
  });
});
