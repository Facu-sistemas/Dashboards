import { describe, expect, it } from 'vitest';
import { TURNO_PLANTA, turnoDelDia, turnoDesdeEntrada } from './rrhh-horario';
import { extraRedondeadaHs } from './rrhh-horas-extra';
import { evaluarDia } from './rrhh-jornada';
import { cambioDeHorarioMin } from './odoo/rrhh-novedades';
import { evaluarEmpleadoAusentismo, type EmpleadoAus } from './rrhh-ausentismo';
import { fichadaDesdeOdoo, tiempoExtraDia } from './rrhh-horas-extras-reglas';

const GALLARDO = [{ desde: '2026-12-07', entrada: '05:00' }];
const CINCO = turnoDesdeEntrada('05:00');

describe('turnoDelDia', () => {
  it('la salida es la entrada más 8 h 18 min', () => {
    expect(CINCO).toEqual({ entrada: '05:00', salida: '13:18' });
    expect(turnoDesdeEntrada('06:00')).toEqual(TURNO_PLANTA);
  });
  it('vale desde su fecha; antes, el de planta', () => {
    expect(turnoDelDia(GALLARDO, '2026-12-04')).toEqual(TURNO_PLANTA);
    expect(turnoDelDia(GALLARDO, '2026-12-07')).toEqual(CINCO);
    expect(turnoDelDia(undefined, '2026-12-07')).toEqual(TURNO_PLANTA);
  });
  it('con varios cambios usa el último vigente, en cualquier orden', () => {
    const h = [{ desde: '2027-01-04', entrada: '06:00' }, ...GALLARDO];
    expect(turnoDelDia(h, '2026-12-31')).toEqual(CINCO);
    expect(turnoDelDia(h, '2027-01-04')).toEqual(TURNO_PLANTA);
  });
});

describe('las reglas con turno de 5:00 a 13:18', () => {
  it('04:48 a 13:19 es jornada completa: ni tarde, ni salida temprana, ni cambio de horario', () => {
    expect(evaluarDia('04:48', '13:19', [], CINCO)).toEqual({ tardeHs: 0, descontarHs: 0, incompleta: null, salidaTempranoHs: 0 });
    expect(cambioDeHorarioMin('04:48', '13:19', CINCO)).toBeNull();
    expect(evaluarDia('04:48', '13:19', []).salidaTempranoHs).toBeGreaterThan(0.9);
    expect(cambioDeHorarioMin('04:48', '13:19')).toBe(-72);
  });
  it('si entra a las 6:00 llega 1 hora tarde', () => {
    expect(evaluarDia('06:00', '14:18', [], CINCO).tardeHs).toBe(1);
  });
  it('las horas extra se cuentan desde las 13:18', () => {
    expect(extraRedondeadaHs(9.3, '14:18', CINCO.salida)).toBe(1);
    expect(extraRedondeadaHs(9.3, '14:18')).toBe(0);
    const f = [fichadaDesdeOdoo('2026-12-29 08:00:00', '2026-12-29 17:18:00')];
    expect(tiempoExtraDia('2026-12-29', f, 'habil', CINCO).segundos).toBe(3600);
    expect(tiempoExtraDia('2026-12-29', f, 'habil').segundos).toBe(0);
  });
  it('Ausentismo: la salida de las 13:19 cuenta antes del cambio y no después', () => {
    const emp: EmpleadoAus = {
      id: 1, nombre: 'x', sector: '', ingreso: '', inicio: '2026-11-16', turnoSeis: true, feriados: new Set(), licencias: [], horarios: GALLARDO,
      fichadas: new Map([['2026-12-04', { entrada: '04:48', salida: '13:19' }], ['2026-12-07', { entrada: '04:48', salida: '13:19' }]]),
    };
    expect(evaluarEmpleadoAusentismo(emp, '2026-12-04', '2026-12-07').eventos.map((e) => e.fecha)).toEqual(['2026-12-04']);
  });
});
