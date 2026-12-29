import { describe, expect, it } from 'vitest';
import { agruparMotivos, contarDiasHabiles, diasHabilesPorMes, disponibilidadCriticas, mesSiguiente, preventivoVsCorrectivo, ultimoDiaDeMes, ventanaMeses, indicadorCriticas, agrupar, alertasDe, fechaArgentina, horasEntre, resumir, type ParadaMant } from './mantenimiento';

const base = (o: Partial<ParadaMant>): ParadaMant => ({
  id: 1,
  nombre: 'x',
  tipo: 'correctivo',
  tipoProblema: 'Falla',
  equipoId: 10,
  equipo: 'CERRADORA 1',
  codigo: 'COS-001',
  tecnico: 'David Quinteros',
  reportadoPor: 'Rivadero',
  etapa: 'Finalizado',
  deteccion: '2026-12-17 12:00:00',
  intervencion: '2026-12-17 12:30:00',
  reparacion: '2026-12-17 14:00:00',
  finalizado: '2026-12-17 15:00:00',
  fecha: '2026-12-17',
  horasParada: 2,
  horasTrabajo: 1.5,
  alertas: [],
  ...o,
});

describe('horasEntre', () => {
  it('horas corridas con 2 decimales', () => {
    expect(horasEntre('2026-12-17 18:00:00', '2026-12-18 12:30:00')).toBe(18.5);
    expect(horasEntre('2026-12-17 10:00:00', '2026-12-17 10:20:00')).toBe(0.33);
  });
  it('null si falta una fecha o si la segunda es anterior', () => {
    expect(horasEntre(null, '2026-12-17 10:00:00')).toBeNull();
    expect(horasEntre('2026-12-17 10:00:00', '2026-12-17 09:00:00')).toBeNull();
  });
});

describe('fechaArgentina', () => {
  it('resta 3 horas: las 01:00 UTC son del día anterior', () => {
    expect(fechaArgentina('2026-12-18 01:00:00')).toBe('2026-12-17');
    expect(fechaArgentina('2026-12-18 03:00:00')).toBe('2026-12-18');
  });
});

describe('alertasDe', () => {
  it('sin alertas cuando las fechas cierran', () => {
    expect(alertasDe(base({}))).toEqual([]);
  });
  it('marca fechas incoherentes, faltantes y paradas largas', () => {
    expect(alertasDe(base({ reparacion: null }))[0]).toMatch(/Sin fecha de reparación/);
    expect(alertasDe(base({ intervencion: '2026-12-18 10:00:00' }))).toContain('La intervención es posterior a la reparación');
    expect(alertasDe(base({ finalizado: '2026-12-17 13:00:00' }))).toContain('El finalizado es anterior a la reparación');
    expect(alertasDe(base({ reparacion: '2026-12-17 11:00:00', finalizado: null, intervencion: null }))).toContain('La reparación es anterior a la detección');
    expect(alertasDe(base({ horasParada: 336 })).some((a) => a.startsWith('Más de 72'))).toBe(true);
    expect(alertasDe(base({ reparacion: '2027-01-06 10:00:00' }), Date.parse('2026-12-29T12:00:00Z')).some((a) => a.startsWith('La fecha de reparación es futura'))).toBe(true);
  });
});

describe('resumir y agrupar', () => {
  const ps = [
    base({ id: 1, horasParada: 2, horasTrabajo: 1.5 }),
    base({ id: 2, tipo: 'preventivo', horasParada: 0.5, horasTrabajo: null, tecnico: 'Luciano Solano' }),
    base({ id: 3, equipo: 'ESPUMADORA', codigo: 'COM-008', horasParada: 6.92, horasTrabajo: 6.75, alertas: ['x'] }),
  ];
  it('total = preventivo + correctivo', () => {
    const r = resumir(ps);
    expect(r.paradas).toBe(3);
    expect(r.preventivo).toEqual({ paradas: 1, horas: 0.5 });
    expect(r.correctivo).toEqual({ paradas: 2, horas: 8.92 });
    expect(r.horas).toBe(9.42);
    expect(r.horasTrabajo).toBe(8.25);
    expect(r.conAlertas).toBe(1);
  });
  it('agrupa por máquina ordenado por horas', () => {
    const g = agrupar(ps, 'equipo');
    expect(g.map((f) => f.clave)).toEqual(['ESPUMADORA', 'CERRADORA 1']);
    expect(g[1]).toMatchObject({ codigo: 'COS-001', paradas: 2, horasPreventivo: 0.5, horasCorrectivo: 2, horas: 2.5, horasTrabajo: 1.5, conTrabajo: 1 });
  });
  it('agrupa por técnico y usa "Sin asignar" si falta', () => {
    const g = agrupar([...ps, base({ id: 4, tecnico: '', horasParada: 1 })], 'tecnico');
    expect(g.map((f) => f.clave)).toEqual(['David Quinteros', 'Sin asignar', 'Luciano Solano']);
  });
});

describe('contarDiasHabiles', () => {
  const lunAVie = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
    return d >= 1 && d <= 5;
  };
  it('cuenta lunes a viernes, inclusive', () => {
    expect(contarDiasHabiles('2026-12-14', '2026-12-20', lunAVie)).toBe(5);
    expect(contarDiasHabiles('2026-12-19', '2026-12-20', lunAVie)).toBe(0);
    expect(contarDiasHabiles('2026-12-14', '2026-12-14', lunAVie)).toBe(1);
  });
  it('respeta feriados', () => {
    expect(contarDiasHabiles('2026-12-14', '2026-12-18', (i) => lunAVie(i) && i !== '2026-12-16')).toBe(4);
  });
});

describe('indicadorCriticas', () => {
  const crit = [
    { equipoId: 10, nombre: 'CERRADORA 1', codigo: 'COS-001', sector: 'Costura' },
    { equipoId: 20, nombre: 'CNC 1', codigo: 'CNC-001', sector: 'Carpintería' },
  ];
  it('horas de parada de críticas ÷ (máquinas × días × jornada)', () => {
    const ps = [base({ equipoId: 10, horasParada: 8 }), base({ id: 2, equipoId: 10, horasParada: 4 }), base({ id: 3, equipoId: 99, horasParada: 50 })];
    const r = indicadorCriticas(ps, crit, 10, 8);
    expect(r.horasParada).toBe(12);
    expect(r.horasDisponibles).toBe(160);
    expect(r.pctParada).toBe(7.5);
    expect(r.filas[0]!.nombre).toBe('CERRADORA 1');
    expect(r.filas[0]!.disponibilidad).toBe(85);
    expect(r.filas[1]!.disponibilidad).toBe(100);
  });
  it('sin críticas o sin horas disponibles no hay porcentaje', () => {
    expect(indicadorCriticas([base({})], [], 10, 8).pctParada).toBeNull();
    expect(indicadorCriticas([base({})], crit, 0, 8).pctParada).toBeNull();
  });
  it('la disponibilidad no baja de 0', () => {
    expect(indicadorCriticas([base({ horasParada: 500 })], crit, 1, 8).filas[0]!.disponibilidad).toBe(0);
  });
});

describe('agruparMotivos', () => {
  it('agrupa por tipo de problema y ordena por horas', () => {
    const r = agruparMotivos([base({ tipoProblema: 'Falla', horasParada: 2 }), base({ tipoProblema: 'Rotura', horasParada: 5 }), base({ tipoProblema: '', horasParada: 1 }), base({ tipoProblema: 'Falla', horasParada: 2 })]);
    expect(r.map((x) => [x.motivo, x.paradas, x.horas])).toEqual([['Rotura', 1, 5], ['Falla', 2, 4], ['Sin motivo cargado', 1, 1]]);
  });
});

describe('período y disponibilidad', () => {
  it('ventanaMeses cruza el cambio de año', () => {
    expect(ventanaMeses('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(ventanaMeses('2026-12')).toHaveLength(12);
    expect(ventanaMeses('2026-12')[0]).toBe('2026-01');
  });

  it('mesSiguiente cruza el cambio de año', () => {
    expect(mesSiguiente('2026-11')).toBe('2026-12');
    expect(mesSiguiente('2026-12')).toBe('2027-01');
  });

  it('ultimoDiaDeMes', () => {
    expect(ultimoDiaDeMes('2026-02')).toBe('2026-02-28');
    expect(ultimoDiaDeMes('2028-02')).toBe('2028-02-29');
  });

  it('diasHabilesPorMes recorta el primer y el último mes al rango', () => {
    const lunesAViernes = (iso: string) => ![0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
    const r = diasHabilesPorMes('2026-11-16', '2026-12-10', lunesAViernes);
    expect(Object.keys(r)).toEqual(['2026-11', '2026-12']);
    expect(r['2026-11']).toBe(11); // 16/11 al 30/11
    expect(r['2026-12']).toBe(8); // 1/12 al 10/12
  });

  it('preventivoVsCorrectivo: horas de preventivo ÷ horas totales', () => {
    const r = preventivoVsCorrectivo([base({ id: 1, tipo: 'preventivo', horasParada: 7 }), base({ id: 2, tipo: 'correctivo', horasParada: 3 })]);
    expect(r).toEqual({ horasPreventivo: 7, horasCorrectivo: 3, horasTotal: 10, pctPreventivo: 70 });
    expect(preventivoVsCorrectivo([]).pctPreventivo).toBeNull();
  });

  it('disponibilidadCriticas: solo cuentan las máquinas críticas', () => {
    const paradas = [base({ id: 1, equipoId: 10, horasParada: 4 }), base({ id: 2, equipoId: 10, tipo: 'preventivo', horasParada: 4 }), base({ id: 3, equipoId: 99, horasParada: 50 })];
    const r = disponibilidadCriticas(paradas, [{ equipoId: 10, nombre: 'CERRADORA 1', codigo: 'COS-001', sector: 'Cosido' }], 10, 8);
    expect(r.horasDisponibles).toBe(80);
    expect(r.horasParada).toBe(8);
    expect(r.horasPreventivo).toBe(4);
    expect(r.pctParada).toBe(10);
    expect(r.disponibilidad).toBe(90);
  });

  it('disponibilidadCriticas sin críticas o sin días hábiles da null', () => {
    expect(disponibilidadCriticas([], [], 10, 8).disponibilidad).toBeNull();
    expect(disponibilidadCriticas([], [{ equipoId: 1, nombre: 'x', codigo: '', sector: '' }], 0, 8).disponibilidad).toBeNull();
  });
});
