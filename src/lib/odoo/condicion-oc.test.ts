import { describe, expect, it } from 'vitest';
import { condicionDeFila, DIAS_ANTES_DEFECTO, PCT_OC_DEFECTO } from './condicion-oc';

describe('condicionDeFila', () => {
  it('usa los valores de la ficha', () => {
    expect(condicionDeFila({ x_studio_pct_al_emitir_oc: 30, x_studio_dias_saldo_antes_llegada: 45 })).toEqual({ pctOc: 30, diasAntesLlegada: 45 });
  });
  it('en 0 toma 20 % y 60 días', () => {
    expect(condicionDeFila({ x_studio_pct_al_emitir_oc: 0, x_studio_dias_saldo_antes_llegada: 0 })).toEqual({ pctOc: PCT_OC_DEFECTO, diasAntesLlegada: DIAS_ANTES_DEFECTO });
  });
  it('topea el % en 100', () => {
    expect(condicionDeFila({ x_studio_pct_al_emitir_oc: 150, x_studio_dias_saldo_antes_llegada: 10 }).pctOc).toBe(100);
  });
});
