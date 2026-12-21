import { describe, expect, it } from 'vitest';
import { calcAuditoria, itemsDe, pesoItem, type Puntaje } from './s5-calc';

const ids = (n: number) => Array.from({ length: n }, (_, k) => `i${k + 1}`);
const todos = (v: Puntaje) => Object.fromEntries(ids(22).map((id) => [id, v]));
const base = { tipo: 'interior' as const, area: 'Almacén', manual: null };

describe('ponderación de Selección (interior)', () => {
  it('los dos primeros criterios pesan 2 y Selección suma 50 puntos', () => {
    const sel = itemsDe('interior', 'Corte de poliéter living').filter((i) => i.s === 1);
    expect(sel.map(pesoItem)).toEqual([2, 2, 1, 1, 1, 1, 1, 1]);
    expect(sel.reduce((t, i) => t + 5 * pesoItem(i), 0)).toBe(50);
  });
  it('con todo en 5 da 100 % y con todo en 1 da 20 %', () => {
    expect(calcAuditoria({ ...base, puntajes: todos(5) }).pct).toBeCloseTo(100, 6);
    expect(calcAuditoria({ ...base, puntajes: todos(1) }).pct).toBeCloseTo(20, 6);
  });
  it('un 1 en un criterio doble baja más que un 1 en uno simple', () => {
    const doble = calcAuditoria({ ...base, puntajes: { ...todos(5), i1: 1 } });
    const simple = calcAuditoria({ ...base, puntajes: { ...todos(5), i3: 1 } });
    expect(doble.porS[1]!).toBeLessThan(simple.porS[1]!);
    expect(doble.porS[1]!).toBeCloseTo(((1 * 2 + 5 * 2 + 5 * 6) / 50) * 100, 6);
  });
  it('el peso de la auditoría suma las ponderaciones de los ítems puntuados', () => {
    expect(calcAuditoria({ ...base, puntajes: { i1: 5, i3: 5 } }).peso).toBe(3);
  });
});

describe('reprobación por criterios críticos de Selección', () => {
  it('reprueba si el 1 y el 5 puntúan 1, aunque el resto esté perfecto', () => {
    const r = calcAuditoria({ ...base, puntajes: { ...todos(5), i1: 1, i5: 1 } });
    expect(r.reprobada).toBe(true);
    expect(r.pct!).toBeGreaterThan(70);
  });
  it('no reprueba con uno solo, con un 2, ni con el 5 sin evaluar', () => {
    expect(calcAuditoria({ ...base, puntajes: { ...todos(5), i1: 1 } }).reprobada).toBe(false);
    expect(calcAuditoria({ ...base, puntajes: { ...todos(5), i1: 1, i5: 2 } }).reprobada).toBe(false);
    expect(calcAuditoria({ ...base, puntajes: { i1: 1 } }).reprobada).toBe(false);
  });
  it('no rige en el exterior', () => {
    expect(calcAuditoria({ tipo: 'exterior', area: 'Norte', manual: null, puntajes: { i1: 1, i5: 1 } }).reprobada).toBe(false);
  });
});
