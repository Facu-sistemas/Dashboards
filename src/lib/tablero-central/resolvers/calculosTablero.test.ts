import { describe, expect, it } from 'vitest';
import { calcularRotacion } from './rotacionPersonal';
import { indiceGeneral, indicePorProveedor } from './califProveedoresCalc';
import { totalesMesCerrado } from './presupuestoCompras';

describe('rotación', () => {
  it('bajas / dotación promedio', () => {
    const emps = [
      { ingreso: null, egreso: null },
      { ingreso: null, egreso: '2026-11-30' },
      { ingreso: '2026-11-10', egreso: null },
      { ingreso: null, egreso: '2026-10-05' },
    ];
    const r = calcularRotacion(emps, '2026-11-01', '2026-11-30');
    expect(r).toMatchObject({ bajas: 1, dotInicio: 2, dotFin: 3 });
    expect(r.valor).toBeCloseTo((1 / 2.5) * 100);
  });
});

describe('calificación de proveedores', () => {
  const l = (proveedor: string, prom: string, rec: string | null, prometido: number, recibido: number) =>
    ({ proveedor, fechaPrometida: prom, prometido, recibido, devuelto: 0, recepciones: rec ? [{ fecha: rec, remito: 'x', cantidad: recibido }] : [] }) as never;
  it('reescala plazo y cantidad sobre 40 %', () => {
    const p = indicePorProveedor([l('A', '2026-11-10', '2026-11-10', 10, 10), l('A', '2026-11-10', '2026-11-12', 10, 5)]);
    expect(p[0]!.pctPlazo).toBe(50);
    expect(p[0]!.pctCantidad).toBe(75);
    expect(p[0]!.indice).toBeCloseTo((0.25 * 50 + 0.15 * 75) / 0.4);
    expect(indiceGeneral([])).toBeNull();
  });
});

describe('presupuesto compras', () => {
  it('mes cerrado de cerrados[]', () => {
    const libro = { cols: [], rows: [], cerrados: [{ clave: 202610, mes: 'oct', rows: [[0, 0, 0, 0, 0, 0, 0, 0, 100, 120], [0, 0, 0, 0, 0, 0, 0, 0, 100, 80]] }] };
    expect(totalesMesCerrado(libro, 202610)).toEqual({ presupuesto: 200, real: 200 });
    expect(totalesMesCerrado(libro, 202611)).toBeNull();
  });
});
