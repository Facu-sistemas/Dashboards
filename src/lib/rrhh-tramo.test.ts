import { describe, expect, it } from 'vitest';
import { minutosTramo, tramoConHoras, tramoParaOdoo, tramoSugerido, utcOdoo } from './rrhh-tramo';

const planta = { entrada: '06:00', salida: '14:18' };
const cinco = { entrada: '05:00', salida: '13:18' };

describe('tramoSugerido', () => {
  it('llegó tarde: desde el inicio del turno hasta que entró', () => {
    expect(tramoSugerido({ entrada: '07:27', salida: '14:20', turno: planta }, 1.45)).toEqual({ desde: '06:00', hasta: '07:27' });
  });
  it('se fue antes: desde que se fue hasta el cierre', () => {
    expect(tramoSugerido({ entrada: '05:58', salida: '12:18', turno: planta }, 2)).toEqual({ desde: '12:18', hasta: '14:18' });
  });
  it('llegó tarde y se fue antes: un solo tramo con el total, del lado que más pesa', () => {
    expect(tramoSugerido({ entrada: '06:30', salida: '12:18', turno: planta }, 2.5)).toEqual({ desde: '11:48', hasta: '14:18' });
  });
  it('usa el horario propio de la persona', () => {
    expect(tramoSugerido({ entrada: '06:00', salida: '13:18', turno: cinco }, 1)).toEqual({ desde: '05:00', hasta: '06:00' });
    expect(tramoSugerido({ entrada: '05:00', salida: '12:18', turno: cinco }, 1)).toEqual({ desde: '12:18', hasta: '13:18' });
  });
  it('sin fichadas arranca en el inicio del turno', () => {
    expect(tramoSugerido({ entrada: null, salida: null, turno: planta }, 8.3)).toEqual({ desde: '06:00', hasta: '14:18' });
  });
});

describe('tramoConHoras', () => {
  it('no se pasa del cierre del turno', () => {
    expect(tramoConHoras('13:00', 2, planta)).toEqual({ desde: '12:18', hasta: '14:18' });
  });
});

describe('tramoParaOdoo', () => {
  it('dentro del calendario queda igual', () => {
    expect(tramoParaOdoo({ desde: '09:00', hasta: '10:45' })).toEqual({ desde: '09:00', hasta: '10:45', corrido: false });
  });
  it('lo que cae afuera se corre sin perder horas', () => {
    expect(tramoParaOdoo({ desde: '05:00', hasta: '06:30' })).toEqual({ desde: '06:00', hasta: '07:30', corrido: true });
    expect(tramoParaOdoo({ desde: '14:00', hasta: '15:00' })).toEqual({ desde: '13:18', hasta: '14:18', corrido: true });
  });
});

it('minutos y hora UTC', () => {
  expect(minutosTramo({ desde: '09:00', hasta: '10:45' })).toBe(105);
  expect(minutosTramo({ desde: '', hasta: '10:45' })).toBeNaN();
  expect(utcOdoo('2026-12-17', '09:00')).toBe('2026-12-17 12:00:00');
});
