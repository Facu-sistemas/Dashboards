import { describe, expect, it } from 'vitest';
import { accionExclusivo, clasificarProducto, cobertura, filasExclusivos, type ClasificacionManual, type ProductoDemanda } from './kanban-cobertura';

const vacio: ClasificacionManual = { confirmados: [], propios: [] };
const prod = (id: number, nombre: string, kanban: boolean, demanda90: number, clientes: number[]): ProductoDemanda => ({
  id,
  nombre,
  categoria: 'Colchones',
  kanban,
  demanda90,
  clientes12m: clientes.map((u, i) => ({ id: i + 1, nombre: `C${i + 1}`, unidades: u })),
});

describe('cobertura de demanda', () => {
  it('12.349 de 24.679 es 50,04 % y 11.081 de 15.779 es 70,23 %, sin mezclar denominadores', () => {
    const c = cobertura([
      { ...clasificarProducto(prod(1, 'K propio', true, 11081, [5000, 4000, 3000]), vacio) },
      { ...clasificarProducto(prod(2, 'NK propio', false, 4698, [2000, 2000, 2000]), vacio) },
      { ...clasificarProducto(prod(3, 'K exclusivo', true, 1268, [1500]), vacio) },
      { ...clasificarProducto(prod(4, 'NK exclusivo', false, 7632, [8000]), vacio) },
    ]);
    expect(c.denTotal).toBe(24679);
    expect(c.numTotal).toBe(12349);
    expect(c.pctTotal).toBeCloseTo(50.04, 1);
    expect(c.denElegible).toBe(15779);
    expect(c.numElegible).toBe(11081);
    expect(c.pctElegible).toBeCloseTo(70.23, 1);
    expect(c.excluidas).toBe(8900);
  });
  it('sin demanda no hay porcentaje', () => {
    expect(cobertura([]).pctTotal).toBeNull();
  });
});

describe('exclusivos', () => {
  it('un solo cliente con historial suficiente es posible exclusivo, no confirmado', () => {
    const r = clasificarProducto(prod(1, 'ARES 140X190X28', true, 940, [500]), vacio);
    expect(r.clase).toBe('posible-exclusivo');
    expect(accionExclusivo(r)).toBe('Validar');
  });
  it('sin historial suficiente queda pendiente y fuera del elegible', () => {
    const r = clasificarProducto(prod(1, 'X', false, 5, [5]), vacio);
    expect(r.clase).toBe('pendiente');
    expect(cobertura([r]).denElegible).toBe(0);
  });
  it('la clasificación manual prevalece sobre la inferencia', () => {
    const manual: ClasificacionManual = { confirmados: [{ patron: 'CORONA.*NO\\s*VOL', cliente: 'X', motivo: 'Martín' }], propios: [{ patron: 'ZINUS', cliente: '', motivo: 'Propio por decisión' }] };
    const corona = clasificarProducto(prod(1, 'ESPUMA CORONA 140X190X24 NO VOL', true, 1268, [300, 200, 100, 50]), manual);
    expect(corona.clase).toBe('exclusivo-confirmado');
    expect(corona.origen).toBe('manual');
    expect(accionExclusivo(corona)).toBe('Revisar baja');
    const zinus = clasificarProducto(prod(2, 'POCKET ZINUS', true, 100, [300]), manual);
    expect(zinus.clase).toBe('propio');
  });
  it('muchos clientes sin concentración es propio y no entra al cuadro', () => {
    const r = clasificarProducto(prod(1, 'COMFORT', true, 200, [30, 30, 30, 30]), vacio);
    expect(r.clase).toBe('propio');
    expect(filasExclusivos([r])).toHaveLength(0);
  });
  it('concentración alta con dos clientes también es posible exclusivo', () => {
    const r = clasificarProducto(prod(1, 'P', false, 100, [95, 5]), vacio);
    expect(r.clase).toBe('posible-exclusivo');
    expect(accionExclusivo(r)).toBe('No sugerir alta');
  });
});
