import { describe, expect, it } from 'vitest';
import { esUnidadDiscreta, minMaxParaOdoo, redondearArriba } from './minmax-odoo';

const base = { minFijo: null, maxFijo: null, multiplo: 0, lote: 0, unidad: 'Unidades' };

describe('mín/máx para Odoo', () => {
  it('en unidades redondea para arriba al entero (almohadas: 75,54 / 157 → 76 / 157)', () => {
    const r = minMaxParaOdoo({ ...base, minCalc: 75.54, maxCalc: 157 });
    expect(r).toEqual({ minimo: 76, maximo: 157, redondeo: 'entero', porLote: false });
  });

  it('en metros sin múltiplo deja los decimales', () => {
    const r = minMaxParaOdoo({ ...base, unidad: 'Metros', minCalc: 120.4, maxCalc: 206.7 });
    expect(r.minimo).toBe(120.4);
    expect(r.maximo).toBe(206.7);
    expect(r.redondeo).toBeNull();
  });

  it('con múltiplo redondea al múltiplo', () => {
    const r = minMaxParaOdoo({ ...base, unidad: 'Metros', multiplo: 50, minCalc: 120, maxCalc: 206 });
    expect([r.minimo, r.maximo, r.redondeo]).toEqual([150, 250, 'multiplo']);
  });

  it('el lote mínimo sube el máximo a mínimo + lote (tela infantil: 120 / 206, lote 400 → 120 / 520)', () => {
    const r = minMaxParaOdoo({ ...base, unidad: 'Metros', lote: 400, minCalc: 120, maxCalc: 206 });
    expect([r.minimo, r.maximo, r.porLote]).toEqual([120, 520, true]);
  });

  it('el lote no baja un máximo que ya es mayor, ni pisa el máximo fijo', () => {
    expect(minMaxParaOdoo({ ...base, lote: 10, minCalc: 100, maxCalc: 300 }).porLote).toBe(false);
    const r = minMaxParaOdoo({ ...base, lote: 400, minCalc: 100, maxCalc: 150, maxFijo: 200 });
    expect([r.maximo, r.porLote]).toEqual([200, false]);
  });

  it('los fijos enteros quedan igual; tolera coma flotante', () => {
    expect(minMaxParaOdoo({ ...base, minCalc: 1, maxCalc: 2, minFijo: 80, maxFijo: 150 })).toMatchObject({ minimo: 80, maximo: 150 });
    expect(redondearArriba(75.0000000001, 1)).toBe(75);
    expect(esUnidadDiscreta('Unidades')).toBe(true);
    expect(esUnidadDiscreta('Metros')).toBe(false);
  });
});
