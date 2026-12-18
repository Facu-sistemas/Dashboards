import { describe, expect, it } from 'vitest';
import { agrupar, alertasDe, fechaArgentina, horasEntre, resumir, type ParadaMant } from './mantenimiento';

const base = (o: Partial<ParadaMant>): ParadaMant => ({
  id: 1,
  nombre: 'x',
  tipo: 'correctivo',
  tipoProblema: 'Falla',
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
