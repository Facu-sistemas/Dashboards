import { describe, expect, it } from 'vitest';
import { acumular, distribucion, pctEnPlazo, percentil, plazoDias, promedioDias, semaforoEntrega, type FilaEntrega } from './pedido-remito';

const fila = (familia: FilaEntrega['familia'], hist: Record<string, number>): FilaEntrega => ({ id: 1, nombre: 'x', familia, sub: 's', kanban: false, hist });

describe('pedido a remito', () => {
  it('plazo progresivo en 2027', () => {
    expect(['2026-12', '2027-01', '2027-04', '2027-07', '2027-10', '2028-01'].map((m) => plazoDias('colchones', m))).toEqual([15, 15, 10, 7, 5, 5]);
    expect(plazoDias('sillones', '2027-11')).toBe(30);
  });
  it('cada mes se compara con su propio plazo', () => {
    const a = acumular([{ mes: '2027-01', filas: [fila('colchones', { '12': 10 })] }, { mes: '2027-04', filas: [fila('colchones', { '12': 10 })] }]);
    expect(pctEnPlazo(a)).toBe(50);
    expect(promedioDias(a)).toBe(12);
  });
  it('percentil y distribución', () => {
    const a = acumular([{ mes: '2026-12', filas: [fila('sillones', { '5': 8, '20': 1, '70': 1 })] }]);
    expect(percentil(a, 0.5)).toBe(5);
    expect(percentil(a, 0.9)).toBe(20);
    expect(distribucion(a)).toEqual([80, 0, 0, 10, 0, 10]);
  });
  it('semáforo contra la meta de 90 %', () => {
    expect([90, 89.9, 81, 80.9, null].map(semaforoEntrega)).toEqual(['verde', 'amarillo', 'amarillo', 'rojo', 'sin-dato']);
  });
});
