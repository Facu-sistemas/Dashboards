import { describe, expect, it } from 'vitest';
import { etiquetaPeriodo, mesesDelPeriodo, valorDelPeriodo } from './periodo';

describe('mesesDelPeriodo', () => {
  it('mes, trimestre calendario hasta el mes y acumulado del año', () => {
    expect(mesesDelPeriodo('mes', '2026-11')).toEqual(['2026-11']);
    expect(mesesDelPeriodo('trimestre', '2026-11')).toEqual(['2026-10', '2026-11']);
    expect(mesesDelPeriodo('trimestre', '2026-12')).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(mesesDelPeriodo('trimestre', '2026-01')).toEqual(['2026-01']);
    expect(mesesDelPeriodo('acumulado', '2026-03')).toEqual(['2026-01', '2026-02', '2026-03']);
  });
  it('etiqueta', () => {
    expect(etiquetaPeriodo('mes', '2026-11')).toBeNull();
    expect(etiquetaPeriodo('trimestre', '2026-12')).toBe('T4 2026 (oct–dic)');
    expect(etiquetaPeriodo('acumulado', '2026-11')).toBe('Acumulado 2026 (ene–nov)');
  });
});

describe('valorDelPeriodo', () => {
  const mesesSerie = ['2026-09', '2026-10', '2026-11', '2026-12'];
  it('porcentaje: promedia los meses con dato (y sus objetivos)', () => {
    const r = valorDelPeriodo({ unidad: '%', objetivo: 90 }, ['2026-10', '2026-11', '2026-12'], mesesSerie, [50, 80, null, 100], [90, 90, 90, 80]);
    expect(r.valor).toBe(90);
    expect(r.objetivo).toBe(85);
    expect(r.conDato).toBe(2);
    expect(r.total).toBe(3);
  });
  it('montos: suma valor y objetivo', () => {
    const r = valorDelPeriodo({ unidad: '$M', objetivo: 10 }, ['2026-10', '2026-11'], mesesSerie, [1, 4, 6, 0], [null, 10, 10, 10]);
    expect(r.valor).toBe(10);
    expect(r.objetivo).toBe(20);
  });
  it('sin ningún dato: valor null', () => {
    expect(valorDelPeriodo({ unidad: '%', objetivo: 90 }, ['2026-10'], mesesSerie, [null, null, null, null], undefined).valor).toBeNull();
  });
});

describe('valorDelPeriodo con serie ya acumulada', () => {
  it('toma el último mes del período, sin promediar', () => {
    const r = valorDelPeriodo({ unidad: '%', objetivo: 2, serieAcumulada: true }, ['2026-01', '2026-02'], ['2026-01', '2026-02'], [5, 2.91], [2.5, 2.5]);
    expect(r.valor).toBe(2.91);
    expect(r.objetivo).toBe(2.5);
  });
});
