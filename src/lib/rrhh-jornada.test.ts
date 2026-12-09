import { describe, expect, it } from 'vitest';
import { evaluarDia, llegadaTardeCrudaHs, presentismoMadera, presentismoSoiva, salidaTempranoHs } from './rrhh-jornada';

const min = (m: number) => m / 60;

describe('llegadas tarde (desde las 6:00, sin tolerancia, segundos truncados)', () => {
  it('cuenta desde las 6:00 aunque sea 1 minuto', () => {
    expect(llegadaTardeCrudaHs('06:01')).toBeCloseTo(min(1));
    expect(llegadaTardeCrudaHs('06:00')).toBe(0);
    expect(llegadaTardeCrudaHs('05:40')).toBe(0);
  });

  it('trunca los segundos día por día: 06:00:59 = 0 min, 06:14:59 = 14 min', () => {
    expect(llegadaTardeCrudaHs('2026-11-18 09:00:59')).toBe(0);
    expect(llegadaTardeCrudaHs('2026-11-18 09:14:59')).toBeCloseTo(min(14));
    expect(llegadaTardeCrudaHs('2026-11-18 09:01:00')).toBeCloseTo(min(1));
  });

  it('la quincena suma minutos enteros: tres días de 4 min 59 s = 12 min', () => {
    const total = [0, 1, 2].reduce((s) => s + llegadaTardeCrudaHs('2026-11-18 09:04:59'), 0);
    expect(Math.round(total * 60)).toBe(12);
  });

  it('acepta el datetime UTC de Odoo (6:50 argentinas = 09:50 UTC)', () => {
    expect(llegadaTardeCrudaHs('2026-11-18 09:50:00')).toBeCloseTo(min(50));
  });
});

describe('evaluarDia', () => {
  it('sin permiso cargado: toda la tardanza se descuenta', () => {
    const d = evaluarDia('06:25', '14:18', []);
    expect(d.tardeHs).toBeCloseTo(min(25));
    expect(d.descontarHs).toBeCloseTo(min(25));
    expect(d.incompleta).toBeNull();
  });

  it('con el sin goce de la tardanza ya cargado: cuenta como tarde pero no se descuenta dos veces', () => {
    const d = evaluarDia('06:50', '14:18', [{ tipo: 'Permisos sin pagar', horas: 0.83 }]);
    expect(d.tardeHs).toBeCloseTo(min(50));
    expect(d.descontarHs).toBe(0);
    expect(d.incompleta).toBeNull();
  });

  it('una licencia parcial justificada a la mañana cubre la llegada tarde (ej. trámite) y es jornada incompleta', () => {
    const d = evaluarDia('10:30', '14:18', [{ tipo: 'Tramite', horas: 4.5 }]);
    expect(d.tardeHs).toBe(0);
    expect(d.incompleta).toMatch(/licencia parcial/);
  });

  it('un sin goce que pasa la tardanza es un permiso intermedio (jornada incompleta)', () => {
    const d = evaluarDia('06:05', '12:00', [{ tipo: 'Permisos sin pagar', horas: 2 }]);
    expect(d.incompleta).toBe('permiso sin goce parcial');
  });

  it('salir antes de las 14:18 sin licencia no resta solo: se informa si pasa los 2 min', () => {
    expect(salidaTempranoHs('13:00')).toBeCloseTo(1.3);
    const d = evaluarDia('06:00', '13:00', []);
    expect(d.incompleta).toBeNull();
    expect(d.salidaTempranoHs).toBeCloseTo(1.3);
    expect(evaluarDia('06:00', '14:17', []).salidaTempranoHs).toBe(0);
  });

  it('el banco de horas parcial no es jornada incompleta, pero cubre la llegada tarde', () => {
    const d = evaluarDia('08:00', '14:18', [{ tipo: 'Banco de horas', horas: 2 }]);
    expect(d.incompleta).toBeNull();
    expect(d.tardeHs).toBe(0);
  });
});

describe('presentismo SOIVA (casos del paralelo 16–26/11 de RRHH)', () => {
  it('solo llegadas tarde de más de 15 min: 19 (50, 21, 107 y 16 min)', () => {
    for (const m of [50, 21, 107, 16]) expect(presentismoSoiva({ tardanzaHs: min(m), diasInasistencia: 0, diasIncompletos: 0 }).valor).toBe(19);
  });

  it('15 min o menos no descuenta', () => {
    expect(presentismoSoiva({ tardanzaHs: min(15), diasInasistencia: 0, diasIncompletos: 0 }).valor).toBe(20);
  });

  it('17 si su sin goce es una jornada incompleta y no la llegada tarde', () => {
    expect(presentismoSoiva({ tardanzaHs: min(107), diasInasistencia: 0, diasIncompletos: 1 }).valor).toBe(17);
  });

  it('25 min tarde + enfermedad parcial = 17', () => {
    expect(presentismoSoiva({ tardanzaHs: min(25), diasInasistencia: 0, diasIncompletos: 1 }).valor).toBe(17);
  });

  it('inasistencias restan 3 por día y nunca baja de 0', () => {
    expect(presentismoSoiva({ tardanzaHs: 0, diasInasistencia: 2, diasIncompletos: 0 }).valor).toBe(14);
    expect(presentismoSoiva({ tardanzaHs: 0, diasInasistencia: 9, diasIncompletos: 0 }).valor).toBe(0);
  });
});

describe('presentismo Madereros', () => {
  it('lo pierden con enfermedad, 24 min o 29 min tarde', () => {
    expect(presentismoMadera({ tardanzaHs: 0, enfermedadHs: 79.2, diasInjustificados: 0 }).valor).toBe(0);
    expect(presentismoMadera({ tardanzaHs: min(24), enfermedadHs: 0, diasInjustificados: 0 }).valor).toBe(0);
    expect(presentismoMadera({ tardanzaHs: min(29), enfermedadHs: 0, diasInjustificados: 0 }).valor).toBe(0);
  });

  it('una falta injustificada lo pierde; sin nada se cobra entero', () => {
    expect(presentismoMadera({ tardanzaHs: 0, enfermedadHs: 0, diasInjustificados: 1 }).valor).toBe(0);
    expect(presentismoMadera({ tardanzaHs: min(10), enfermedadHs: 0, diasInjustificados: 0 }).valor).toBe(10);
  });
});
