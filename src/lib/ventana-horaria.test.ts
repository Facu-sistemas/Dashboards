import { describe, expect, it } from 'vitest';
import { horasEnVentana } from './ventana-horaria';

const h = (x: number) => x * 3600;

describe('horasEnVentana', () => {
  it('recorta lo anterior a las 6 y lo posterior a las 18 en día hábil', () => {
    expect(horasEnVentana('2026-12-22', h(5), h(14))).toBe(8);
    expect(horasEnVentana('2026-12-22', h(6), h(20))).toBe(12);
    expect(horasEnVentana('2026-12-22', h(7), h(15.5))).toBe(8.5);
  });
  it('fuera de la franja no suma nada', () => {
    expect(horasEnVentana('2026-12-22', h(18.5), h(21))).toBe(0);
    expect(horasEnVentana('2026-12-22', h(10), h(10))).toBe(0);
  });
  it('sábado, domingo y feriado no se recortan (todo es extra)', () => {
    expect(horasEnVentana('2026-12-26', h(5), h(19))).toBe(14);
    expect(horasEnVentana('2026-12-23', h(5), h(19), new Set(['2026-12-23']))).toBe(14);
  });
});
