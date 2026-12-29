import { describe, expect, it } from 'vitest';
import { mesAMostrar, utilizacionDeAreas, type Apunte } from './presupuestoAreasCalc';

describe('utilizacionDeAreas', () => {
  it('suma plan y real del área, prorratea el mes elegido y acumula desde enero', () => {
    const areaDe = new Map([
      [1, 'COMERCIAL'],
      [2, 'LOGISTICA'],
      [3, 'MAQUINAS'],
    ]);
    const lineas = [
      { area: 'COMERCIAL', posicion: 'FLETE', mes: '2026-01', monto: 100 },
      { area: 'COMERCIAL', posicion: 'FLETE', mes: '2026-02', monto: 200 },
      { area: 'LOGISTICA', posicion: 'FLETE', mes: '2026-02', monto: 999 },
      { area: 'COMERCIAL', posicion: 'FLETE', mes: '2026-03', monto: 999 },
    ];
    const apuntes: Apunte[] = [
      { mes: '2026-01', cuentaId: 10, saldo: 80, distribucion: { '1': 100 } },
      { mes: '2026-02', cuentaId: 10, saldo: 300, distribucion: { '1,3': 50, '2': 50 } },
    ];
    const u = utilizacionDeAreas(['COMERCIAL'], '2026-02', 0.5, lineas, apuntes, new Map([[10, 'FLETE']]), areaDe);
    expect(u).toEqual({ plan: 100, real: 150, planAcum: 200, realAcum: 230, desvios: [{ posicion: 'FLETE', plan: 100, real: 150 }], posiciones: [{ posicion: 'FLETE', plan: 100, real: 150 }] });
  });
});

describe('mesAMostrar', () => {
  it('cambia solo el mes en curso por el anterior, también en enero', () => {
    expect(mesAMostrar('2026-12', '2026-12')).toBe('2026-11');
    expect(mesAMostrar('2027-01', '2027-01')).toBe('2026-12');
    expect(mesAMostrar('2026-10', '2026-12')).toBe('2026-10');
  });
});
