import { describe, expect, it } from 'vitest';
import { asignarFifo } from './demora-fifo';
import { agregarAlGrupo, estadisticas, grupoVacio, sumarGrupos } from './demora-grupos';

const fab = (id: number, fecha: string, cantidad: number) => ({ id, nombre: `MO${id}`, fecha, cantidad });
const des = (id: number, fecha: string, cantidad: number, ordenes: number[] = []) => ({ id, remito: `R${id}`, fecha, cantidad, ordenes });

describe('asignarFifo', () => {
  it('una orden abastece varios remitos y un remito consume varias órdenes', () => {
    const r = asignarFifo([fab(1, '2026-01-01', 5), fab(2, '2026-01-03', 5)], [des(10, '2026-01-05', 3), des(11, '2026-01-06', 7)]);
    expect(r.excesos).toBe(0);
    expect(r.sinTrazabilidad).toEqual([]);
    const de11 = r.asignaciones.filter((a) => a.despacho === 11);
    expect(de11.map((a) => [a.fabricacion, a.cantidad, a.dias])).toEqual([[1, 2, 5], [2, 5, 3]]);
    expect(r.asignaciones.filter((a) => a.fabricacion === 1).length).toBe(2);
  });

  it('no asigna a fabricaciones posteriores: queda sin trazabilidad', () => {
    const r = asignarFifo([fab(1, '2026-02-10', 5)], [des(10, '2026-02-01', 5)]);
    expect(r.asignaciones).toEqual([]);
    expect(r.sinTrazabilidad).toEqual([{ despacho: 10, cantidad: 5 }]);
  });

  it('mismo día = 0 días y nunca supera lo producido', () => {
    const r = asignarFifo([fab(1, '2026-03-01', 4)], [des(10, '2026-03-01', 10)]);
    expect(r.asignaciones).toEqual([{ despacho: 10, fabricacion: 1, cantidad: 4, dias: 0, metodo: 'fifo' }]);
    expect(r.sinTrazabilidad).toEqual([{ despacho: 10, cantidad: 6 }]);
  });

  it('el vínculo directo reserva su orden antes que el FIFO de remitos anteriores', () => {
    const r = asignarFifo([fab(1, '2026-01-01', 5), fab(2, '2026-01-02', 5)], [des(10, '2026-01-10', 5), des(11, '2026-01-11', 5, [1])]);
    expect(r.asignaciones.find((a) => a.despacho === 11)).toMatchObject({ fabricacion: 1, metodo: 'directo', dias: 10 });
    expect(r.asignaciones.find((a) => a.despacho === 10)).toMatchObject({ fabricacion: 2, metodo: 'fifo', dias: 8 });
  });

  it('un remito anterior consume el stock del pasado (stock inicial) antes que los del mes', () => {
    const r = asignarFifo([fab(1, '2025-12-20', 10)], [des(10, '2025-12-25', 6), des(11, '2026-01-05', 6)]);
    expect(r.asignaciones.find((a) => a.despacho === 11)).toMatchObject({ cantidad: 4, dias: 16 });
    expect(r.sinTrazabilidad).toEqual([{ despacho: 11, cantidad: 2 }]);
  });
});

describe('grupos ponderados', () => {
  it('promedio, desvío, mínimo, máximo, cobertura y objetivo ponderados por unidades', () => {
    const g = grupoVacio();
    agregarAlGrupo(g, 2, 3);
    agregarAlGrupo(g, 10, 1);
    g.d = 8;
    const e = estadisticas(g);
    expect(e.promedio).toBe(4);
    expect(e.desvio).toBeCloseTo(Math.sqrt(12), 6);
    expect([e.minimo, e.maximo]).toEqual([2, 10]);
    expect(e.cobertura).toBe(50);
    expect(e.dentroObjetivo).toBe(75);
    const suma = sumarGrupos([g, grupoVacio(), g]);
    expect(suma.n).toBe(8);
    expect(suma.d).toBe(16);
    expect(estadisticas(suma).promedio).toBe(4);
  });
});
