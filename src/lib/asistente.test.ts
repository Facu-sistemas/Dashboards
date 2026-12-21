import { describe, expect, it } from 'vitest';
import { buscar } from './asistente';

describe('buscador del asistente', () => {
  it('encuentra la ficha por el nombre del dato', () => {
    const r = buscar('¿De dónde sale el cumplimiento de proveedores?');
    expect(r[0]?.ficha.tab).toBe('cumplimiento-proveedores');
    expect(r[0]?.puntaje).toBeGreaterThanOrEqual(8);
  });
  it('usa la pestaña abierta para "este dato"', () => {
    const r = buscar('de dónde sale el puntaje', 'gestion-calidad/cinco-s');
    expect(r[0]?.ficha.tab).toBe('cinco-s');
  });
  it('no inventa con preguntas sin relación', () => {
    expect(buscar('receta de empanadas')).toHaveLength(0);
  });
});

describe('ubicación', () => {
  it('"esto" se resuelve por la pestaña abierta, sin nombrarla', () => {
    expect(buscar('¿de dónde sale esto?', 'compras/cumplimiento-proveedores')[0]?.ficha.tab).toBe('cumplimiento-proveedores');
    expect(buscar('¿de dónde sale esto?', 'compras/cumplimiento-proveedores')[0]?.puntaje).toBeGreaterThanOrEqual(8);
  });
});

describe('pregunta suelta en una pestaña', () => {
  it('"planificado" en Plan de Producción trae esa ficha', () => {
    expect(buscar('de donde sale planificado ?', 'manufactura/plan-produccion')[0]?.ficha.tab).toBe('plan-produccion');
  });
  it('una palabra que no matchea igual cae en la pestaña abierta', () => {
    expect(buscar('de donde sale xyzzy', 'manufactura/plan-produccion')[0]?.ficha.tab).toBe('plan-produccion');
  });
});

describe('no contesta cualquier cosa', () => {
  it('"sobra y baja sola" en Inventario inmovilizado NO cae en Plan de Producción', () => {
    const r = buscar('que es sobra y baja sola', 'compras/inventario-inmovilizado');
    expect(r[0]?.ficha.tab).toBe('inventario-inmovilizado');
  });
  it('sin pestaña y sin clave, no devuelve nada', () => {
    expect(buscar('que es sobra y baja sola')).toHaveLength(0);
  });
});
