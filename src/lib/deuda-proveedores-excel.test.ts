import { describe, expect, it } from 'vitest';
import { DEUDA_EXCEL, deudaDesdeExcel, redondearDeuda, tieneDeudaEnParte, type FacturaDeudaExcel } from './deuda-proveedores-excel';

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
  it('con «Ver lo que se debe», un insumo sin % en menos pero con deuda en − entra en la pestaña − (las telas de La Casa del Tapicero)', () => {
    // Insumos reales con deuda en − cuyo proveedor principal tiene 0 % en menos: si se filtraban, la tabla del − mostraba ~$6,2 M en vez de $12,4 M.
    const ids = new Set(DEUDA_EXCEL.filter((f) => f.s === '−').flatMap((f) => f.l.map(([pid]) => pid)).filter((pid) => pid));
    const { porInsumo, otros } = deudaDesdeExcel(ids, meses);
    const filas = [...porInsumo.values()].map((d) => ({ deudaMas: d.mas, deudaMenos: d.menos }));
    const enMenos = filas.filter((f) => tieneDeudaEnParte(f, 'menos'));
    expect(enMenos.length).toBe(ids.size);
    expect(Math.round(suma(enMenos.flatMap((f) => f.deudaMenos)) + suma(otros.menos))).toBe(12366066);
    expect(tieneDeudaEnParte({ deudaMas: [0, 5], deudaMenos: [0, 0] }, 'menos')).toBe(false);
    expect(tieneDeudaEnParte({ deudaMas: [0, 5] }, 'mas')).toBe(true);
    expect(tieneDeudaEnParte({}, 'mas')).toBe(false);
  });
  it('redondeado a pesos, insumos + Otros dan justo el total del Excel en el mes del Excel (todo el − en ene 27)', () => {
    const ids = new Set(DEUDA_EXCEL.flatMap((f) => f.l.map(([pid]) => pid)).filter((pid) => pid));
    const crudo = deudaDesdeExcel(ids, meses);
    const { porInsumo, otros } = redondearDeuda(crudo.porInsumo, crudo.otros);
    const tot = (lado: 'mas' | 'menos') => suma([...porInsumo.values()].flatMap((d) => d[lado])) + suma(otros[lado]);
    expect(tot('menos')).toBe(12366066);
    expect(tot('mas')).toBe(1034613498);
    const menosEne = suma([...porInsumo.values()].map((d) => d.menos[1]!)) + otros.menos[1]!;
    expect(menosEne).toBe(12366066);
    for (const d of [...porInsumo.values(), otros]) expect(d.menos.every((v) => Number.isInteger(v))).toBe(true);
  });
});
