import { describe, expect, it } from 'vitest';
import { DEUDA_EXCEL, deudaDesdeExcel, type FacturaDeudaExcel } from './deuda-proveedores-excel';

const meses = ['2026-12', '2027-01', '2027-02', '2027-03'];
const suma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('deuda tal cual el Excel «Pagos por mes»', () => {
  it('los totales dan igual que el Excel: + $1.034.613.498 y − $12.366.066', () => {
    const { porInsumo, otros } = deudaDesdeExcel(new Set(), meses);
    expect(porInsumo.size).toBe(0);
    expect(Math.round(suma(otros.mas))).toBe(1034613498);
    expect(Math.round(suma(otros.menos))).toBe(12366066);
    expect(DEUDA_EXCEL.length).toBe(73);
  });
  it('reparte por insumo en el mes de pago del Excel; lo que no está en el plan va a Otros', () => {
    const fs: FacturaDeudaExcel[] = [
      { f: 'A', p: 'X', s: '+', v: '2026-12-10', m: '2027-01', l: [[1, 70], [2, 20], [0, 10]] },
      { f: 'B', p: 'Y', s: '−', v: '2027-02-05', m: '2027-02', l: [[1, 5]] },
    ];
    const { porInsumo, otros } = deudaDesdeExcel(new Set([1]), meses, fs);
    expect(porInsumo.get(1)!.mas).toEqual([0, 70, 0, 0]);
    expect(porInsumo.get(1)!.menos).toEqual([0, 0, 5, 0]);
    expect(otros.mas).toEqual([0, 30, 0, 0]);
    expect(porInsumo.get(1)!.facturas.map((x) => x.factura)).toEqual(['A', 'B']);
  });
  it('un mes de pago posterior al plan va al último mes', () => {
    const { otros } = deudaDesdeExcel(new Set(), ['2027-01'], [{ f: 'C', p: 'Z', s: '+', v: '2027-05-01', m: '2027-05', l: [[0, 9]] }]);
    expect(otros.mas).toEqual([9]);
  });
});
