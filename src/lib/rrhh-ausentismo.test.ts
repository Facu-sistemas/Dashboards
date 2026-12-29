import { describe, expect, it } from 'vitest';
import {
  evaluarEmpleadoAusentismo,
  grupoDeMotivo,
  JORNADA_PERFECTA,
  MOTIVO_ENFERMEDAD_GRAVE,
  MOTIVO_IN_ITINERE,
  MOTIVO_ENFERMEDAD_LARGA,
  MOTIVO_SIN_JUSTIFICAR,
  MOTIVO_TARDE,
  MOTIVO_TEMPRANO,
  resumirAusentismo,
  tramosEnfermedad,
  esTramoLargo,
  type EmpleadoAus,
  type LicenciaAus, repartirAusentismo, semaforoAusentismo, sumarRepartos } from './rrhh-ausentismo';

// Noviembre 2026: lunes 23 a viernes 27; sábado 28 y domingo 29.
const base = (extra: Partial<EmpleadoAus> = {}): EmpleadoAus => ({
  id: 1,
  nombre: 'Prueba Uno',
  sector: 'Colchones',
  ingreso: '2020-01-01',
  inicio: '2026-11-23',
  turnoSeis: true,
  feriados: new Set<string>(),
  licencias: [],
  fichadas: new Map(),
  ...extra,
});
const ficha = (entrada: string, salida: string) => ({ entrada, salida });
const completa = (tipo: string, desde: string, hasta = desde): LicenciaAus => ({ tipo, desde, hasta, completa: true, horas: 0 });
const parcial = (tipo: string, desde: string, horas: number): LicenciaAus => ({ tipo, desde, hasta: desde, completa: false, horas });

describe('JORNADA_PERFECTA', () => {
  it('tiene a Chiappero y a Coronel (pedido de RRHH, 22/12)', () => {
    expect([...JORNADA_PERFECTA.keys()].sort((a, b) => a - b)).toEqual([3, 1253]);
  });
});

describe('evaluarEmpleadoAusentismo', () => {
  it('día hábil sin fichada ni licencia: 8,30 hs de falta sin justificar', () => {
    const r = evaluarEmpleadoAusentismo(base(), '2026-11-23', '2026-11-23');
    expect(r.base).toEqual([{ fecha: '2026-11-23', horas: 8.3 }]);
    expect(r.eventos.map((e) => [e.motivo, e.horas])).toEqual([[MOTIVO_SIN_JUSTIFICAR, 8.3]]);
  });

  it('fines de semana y feriados no son base ni ausencia', () => {
    const emp = base({ feriados: new Set(['2026-11-24']) });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-29');
    expect(r.base.map((b) => b.fecha)).toEqual(['2026-11-23', '2026-11-25', '2026-11-26', '2026-11-27']);
  });

  it('las vacaciones suman horas disponibles y no son ausencia', () => {
    const emp = base({ licencias: [completa('Vacaciones', '2026-11-23', '2026-11-24')] });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-24');
    expect(r.base).toHaveLength(2);
    expect(r.eventos).toEqual([]);
  });

  it('el banco de horas de día completo está en la base pero no es ausentismo', () => {
    const emp = base({ licencias: [completa('Banco de horas', '2026-11-23')] });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.base).toHaveLength(1);
    expect(r.eventos).toEqual([]);
  });

  it('enfermedad, accidente, maternidad y sin goce de día completo cuentan con su motivo', () => {
    const emp = base({
      licencias: [
        completa('Baja por enfermedad', '2026-11-23'),
        completa('Accidente', '2026-11-24'),
        completa('Licencia por maternidad', '2026-11-25'),
        completa('Permisos sin pagar', '2026-11-26'),
      ],
    });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-26');
    expect(r.eventos.map((e) => e.motivo)).toEqual(['Enfermedad', 'Accidente de trabajo', 'Maternidad', 'Permiso sin goce']);
    expect(r.eventos.every((e) => e.horas === 8.3)).toBe(true);
  });

  it('un trámite de día completo no cuenta', () => {
    const emp = base({ licencias: [completa('Tramite', '2026-11-23')] });
    expect(evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23').eventos).toEqual([]);
  });

  it('se fue a las 8:00 y no volvió: las horas hasta las 14:18 son ausencia (salida anticipada)', () => {
    const emp = base({ fichadas: new Map([['2026-11-23', ficha('06:00', '08:00')]]) });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.eventos).toHaveLength(1);
    expect(r.eventos[0]!.motivo).toBe(MOTIVO_TEMPRANO);
    expect(r.eventos[0]!.horas).toBe(6.3);
  });

  it('llegó 6:20: 20 minutos de llegada tarde', () => {
    const emp = base({ fichadas: new Map([['2026-11-23', ficha('06:20', '14:30')]]) });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.eventos.map((e) => [e.motivo, e.horas])).toEqual([[MOTIVO_TARDE, 0.33]]);
  });

  it('quien no es del turno de 6:00 (oficina) no suma llegada tarde ni salida anticipada, pero sí sus faltas', () => {
    const emp = base({ turnoSeis: false, fichadas: new Map([['2026-11-23', ficha('08:30', '12:00')]]) });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-24');
    expect(r.base).toHaveLength(2);
    expect(r.eventos.map((e) => [e.fecha, e.motivo])).toEqual([['2026-11-24', MOTIVO_SIN_JUSTIFICAR]]);
  });

  it('jornada completa: base sin ausencia', () => {
    const emp = base({ fichadas: new Map([['2026-11-23', ficha('06:00', '14:30')]]) });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.base).toHaveLength(1);
    expect(r.eventos).toEqual([]);
  });

  it('la llegada tarde que ya cubre un permiso sin goce cargado no se cuenta dos veces', () => {
    const emp = base({
      licencias: [parcial('Permisos sin pagar', '2026-11-23', 20 / 60)],
      fichadas: new Map([['2026-11-23', ficha('06:20', '14:30')]]),
    });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.eventos.map((e) => [e.motivo, e.horas])).toEqual([['Permiso sin goce', 0.33]]);
  });

  it('una enfermedad por horas cuenta sus horas y cubre la llegada tarde hasta esas horas; lo que pasa de ahí es tardanza', () => {
    const emp = base({
      licencias: [parcial('Baja por enfermedad', '2026-11-23', 3)],
      fichadas: new Map([['2026-11-23', ficha('10:00', '14:30')]]),
    });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    // Llegó 4 hs tarde: 3 las cubre la enfermedad, 1 h queda como llegada tarde.
    expect(r.eventos.map((e) => [e.motivo, e.horas])).toEqual([['Enfermedad', 3], [MOTIVO_TARDE, 1]]);
  });

  it('si la enfermedad por horas cubre toda la llegada tarde, no suma tardanza aparte', () => {
    const emp = base({
      licencias: [parcial('Baja por enfermedad', '2026-11-23', 3)],
      fichadas: new Map([['2026-11-23', ficha('08:00', '14:30')]]),
    });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.eventos.map((e) => [e.motivo, e.horas])).toEqual([['Enfermedad', 3]]);
  });

  it('un trámite por horas con fichada completa no cuenta como ausencia', () => {
    const emp = base({
      licencias: [parcial('Tramite', '2026-11-23', 2)],
      fichadas: new Map([['2026-11-23', ficha('06:00', '14:30')]]),
    });
    expect(evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23').eventos).toEqual([]);
  });

  it('sin fichada pero con una licencia por horas: solo se cuenta el resto del día como falta', () => {
    const emp = base({ licencias: [parcial('Baja por enfermedad', '2026-11-23', 3)] });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.eventos.map((e) => [e.motivo, e.horas])).toEqual([['Enfermedad', 3], [MOTIVO_SIN_JUSTIFICAR, 5.3]]);
  });

  it('nunca se pasa de las 8,30 hs del día', () => {
    const emp = base({
      licencias: [parcial('Baja por enfermedad', '2026-11-23', 12)],
      fichadas: new Map([['2026-11-23', ficha('06:00', '14:30')]]),
    });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-23');
    expect(r.eventos.reduce((s, e) => s + e.horas, 0)).toBeLessThanOrEqual(8.3);
  });

  it('antes de su ingreso no suma horas; entre el ingreso y su primera fichada suma horas sin ausencias', () => {
    const emp = base({ ingreso: '2026-11-24', inicio: '2026-11-26' });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-26');
    expect(r.base.map((b) => b.fecha)).toEqual(['2026-11-24', '2026-11-25', '2026-11-26']);
    expect(r.eventos.map((e) => e.fecha)).toEqual(['2026-11-26']);
  });

  it('jornada perfecta (dueños, viajantes…): suma horas disponibles y nunca ausencia', () => {
    const emp = base({ inicio: null, licencias: [completa('Baja por enfermedad', '2026-11-23')], fichadas: new Map([['2026-11-24', ficha('09:00', '10:00')]]) });
    const r = evaluarEmpleadoAusentismo(emp, '2026-11-23', '2026-11-27');
    expect(r.base).toHaveLength(5);
    expect(r.eventos).toEqual([]);
  });

  it('ejemplo de RRHH: 11 días hábiles × 8,30 × 122 = 11.138,60', () => {
    const r = evaluarEmpleadoAusentismo(base({ inicio: null }), '2026-12-16', '2026-12-30');
    expect(r.base).toHaveLength(11);
    expect(r.base.reduce((s, b) => s + b.horas, 0) * 122).toBeCloseTo(11138.6);
  });
});

describe('resumirAusentismo', () => {
  const baseDias = [
    { fecha: '2026-11-23', sector: 'Colchones', horas: 88 },
    { fecha: '2026-11-23', sector: 'Living', horas: 44 },
    { fecha: '2026-11-24', sector: 'Colchones', horas: 88 },
  ];
  const eventos = [
    { fecha: '2026-11-23', sector: 'Colchones', horas: 4 },
    { fecha: '2026-11-23', sector: 'Living', horas: 2 },
    { fecha: '2026-11-24', sector: 'Colchones', horas: 2 },
  ];

  it('suma el período y calcula el porcentaje', () => {
    const r = resumirAusentismo(baseDias, eventos, '2026-11-23', '2026-11-24');
    expect(r).toEqual({ baseHs: 220, ausentesHs: 8, ausentismo: 8 / 220 });
  });

  it('un solo día y un solo sector', () => {
    const r = resumirAusentismo(baseDias, eventos, '2026-11-23', '2026-11-23', 'Colchones');
    expect(r.ausentismo).toBeCloseTo(4 / 88);
  });

  it('sin horas base devuelve null (sin dato, no 0%)', () => {
    expect(resumirAusentismo(baseDias, eventos, '2026-12-01', '2026-12-02').ausentismo).toBeNull();
  });
});

describe('enfermedad grave y accidente in itinere, por la descripción de la licencia', () => {
  const motivos = (licencias: LicenciaAus[], hasta = '2026-11-23') => evaluarEmpleadoAusentismo(base({ licencias }), '2026-11-23', hasta).eventos.map((e) => e.motivo);
  const con = (l: LicenciaAus, descripcion: string): LicenciaAus => ({ ...l, descripcion });
  it('una fractura es grave desde el día 1; una gastroenteritis no', () => {
    expect(motivos([con(completa('Baja por enfermedad', '2026-11-23'), 'FRACTURAS TOBILLOS')])).toEqual([MOTIVO_ENFERMEDAD_GRAVE]);
    expect(motivos([con(completa('Baja por enfermedad', '2026-11-23'), 'GASTROENTERITIS')])).toEqual(['Enfermedad']);
  });
  it('operaciones y accidentes de tránsito también son graves', () => {
    for (const d of ['OPERACION RODILLA', 'Cirugía de hombro', 'ACCIDENTE DE TRÁNSITO. ENFERMEDAD INCULPABLE']) expect(motivos([con(completa('Baja por enfermedad', '2026-11-23'), d)])).toEqual([MOTIVO_ENFERMEDAD_GRAVE]);
    expect(motivos([con(completa('Baja por enfermedad', '2026-11-23'), 'Operario con gripe')])).toEqual(['Enfermedad']);
  });
  it('la renovación de una fractura sigue siendo grave', () => {
    const l = [con(completa('Baja por enfermedad', '2026-11-23'), 'Quebradura'), con(completa('Baja por enfermedad', '2026-11-24'), 'CONTROL')];
    expect(motivos(l, '2026-11-24')).toEqual([MOTIVO_ENFERMEDAD_GRAVE, MOTIVO_ENFERMEDAD_GRAVE]);
  });
  it('in itinere, cargado como accidente o como enfermedad', () => {
    expect(motivos([con(completa('Accidente', '2026-11-23'), 'Accidente In Itínere')])).toEqual([MOTIVO_IN_ITINERE]);
    expect(motivos([con(completa('Baja por enfermedad', '2026-11-23'), 'in itinere, moto')])).toEqual([MOTIVO_IN_ITINERE]);
  });
  it('un accidente de trabajo con fractura sigue siendo accidente de trabajo', () => {
    expect(motivos([con(completa('Accidente', '2026-11-23'), 'fractura de dedo')])).toEqual(['Accidente de trabajo']);
  });
});

describe('enfermedad larga (30 días corridos o más)', () => {
  const tramosEnfermedadLarga = (l: LicenciaAus[], f: Set<string>, corte: string) =>
    tramosEnfermedad(l, f).filter((t) => esTramoLargo(t, corte)).map(({ desde, hasta }) => ({ desde, hasta }));
  const E = 'Baja por enfermedad';
  const F = new Set<string>();
  it('30 días es larga, 29 no', () => {
    expect(tramosEnfermedadLarga([completa(E, '2026-11-01', '2026-11-30')], F, '2027-02-01')).toHaveLength(1);
    expect(tramosEnfermedadLarga([completa(E, '2026-11-01', '2026-11-29')], F, '2027-02-01')).toHaveLength(0);
  });
  it('del día 1 al 29 es corta aunque esté aprobada por más tiempo; desde el día 30 cambia todo el tramo', () => {
    const l = [completa(E, '2026-12-01', '2027-01-31')];
    expect(tramosEnfermedadLarga(l, F, '2026-12-29')).toEqual([]);
    expect(tramosEnfermedadLarga(l, F, '2026-12-30')).toEqual([{ desde: '2026-12-01', hasta: '2027-01-31' }]);
  });
  it('une licencias renovadas si en el medio solo hay fin de semana o feriado', () => {
    // Viernes 13/11 y martes 17/11: en el medio, sábado, domingo y lunes 16.
    const l = [completa(E, '2026-11-17', '2026-12-05'), completa(E, '2026-11-02', '2026-11-13')];
    expect(tramosEnfermedadLarga(l, new Set(['2026-11-16']), '2027-02-01')).toEqual([{ desde: '2026-11-02', hasta: '2026-12-05' }]);
    expect(tramosEnfermedadLarga(l, F, '2027-02-01')).toEqual([]);
  });
  it('cambia el motivo de los días, no las horas', () => {
    const larga = evaluarEmpleadoAusentismo(base({ licencias: [completa(E, '2026-11-24', '2027-01-10')] }), '2026-11-24', '2026-11-24', '2026-12-23').eventos;
    expect(larga.map((e) => [e.motivo, e.horas])).toEqual([[MOTIVO_ENFERMEDAD_LARGA, 8.3]]);
    const corta = evaluarEmpleadoAusentismo(base({ licencias: [completa(E, '2026-11-24')] }), '2026-11-24', '2026-11-24').eventos;
    expect(corta.map((e) => [e.motivo, e.horas])).toEqual([['Enfermedad', 8.3]]);
  });
  it('grupos', () => {
    expect(['Accidente de trabajo', MOTIVO_IN_ITINERE, 'Maternidad', MOTIVO_ENFERMEDAD_LARGA, MOTIVO_ENFERMEDAD_GRAVE].every((m) => grupoDeMotivo(m) === 'inevitable')).toBe(true);
    expect(['Enfermedad', 'Permiso sin goce', MOTIVO_SIN_JUSTIFICAR, MOTIVO_TARDE, MOTIVO_TEMPRANO].every((m) => grupoDeMotivo(m) === 'controlable')).toBe(true);
  });
});

describe('semáforo y reparto de la cabecera', () => {
  it('verde menos de 4%, amarillo de 4% a 5%, rojo más de 5% (redondeado como se lee)', () => {
    expect([0.039, 0.03996, 0.04, 0.05, 0.0504, 0.0506].map(semaforoAusentismo)).toEqual(['green', 'yellow', 'yellow', 'yellow', 'yellow', 'red']);
  });

  it('reparte en controlable e inevitable y acumula ponderando por horas', () => {
    const base = [{ fecha: '2026-12-01', sector: 'A', horas: 100 }];
    const eventos = [
      { fecha: '2026-12-01', sector: 'A', horas: 3, motivo: 'Enfermedad' },
      { fecha: '2026-12-01', sector: 'A', horas: 2, motivo: 'Accidente de trabajo' },
    ];
    const dic = repartirAusentismo(base, eventos, '2026-12-01', '2026-12-31');
    expect(dic).toEqual({ baseHs: 100, controlableHs: 3, inevitableHs: 2 });
    expect(sumarRepartos([dic, { baseHs: 300, controlableHs: 1, inevitableHs: 0 }])).toEqual({ baseHs: 400, controlableHs: 4, inevitableHs: 2 });
  });
});
