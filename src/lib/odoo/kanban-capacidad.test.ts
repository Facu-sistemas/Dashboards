import { describe, it, expect } from 'vitest';
import { capacidadKanban, escenario, CUPO_KANBAN } from './kanban-capacidad';

describe('capacidad Kanban', () => {
  it('parámetros: 2.000 físicas = 1.800 Kanban + 200 reserva', () => {
    expect(CUPO_KANBAN).toBe(1800);
    expect(escenario(2500)).toEqual({ fisica: 2500, reserva: 200, cupo: 2300 });
    expect(escenario(NaN).cupo).toBe(1800);
  });
  it('no escala: muestra brecha cuando la suma de máximos pasa el cupo', () => {
    const r = capacidadKanban([{ id: 1, nombre: 'A', nivelMaximo: 1500 }, { id: 2, nombre: 'B', nivelMaximo: 600 }, { id: 3, nombre: 'C', nivelMaximo: 0 }], 1800);
    expect(r.sumaMaximos).toBe(2100);
    expect(r.brecha).toBe(300);
    expect(r.entra).toBe(false);
    expect(r.filas.map((f) => f.nombre)).toEqual(['A', 'B']);
    expect(r.filas[1]?.acumulado).toBe(2100);
  });
  it('entra si la suma es menor al cupo', () => {
    const r = capacidadKanban([{ id: 1, nombre: 'A', nivelMaximo: 500 }], 1800);
    expect(r.entra).toBe(true);
    expect(r.brecha).toBe(-1300);
  });
});
