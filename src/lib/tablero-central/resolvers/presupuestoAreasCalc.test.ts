import { describe, expect, it } from 'vitest';
import { mesAMostrar, periodosPresupuesto, sacarManoObraDirecta, utilizacionDeAreas, type Apunte } from './presupuestoAreasCalc';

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

describe('sacarManoObraDirecta', () => {
  it('saca solo la parte directa de las cuentas de sueldos', () => {
    const apuntes: Apunte[] = [
      { mes: '2027-01', cuentaId: 10, saldo: 1000, distribucion: { '16': 60, '20': 40 } }, // sueldos: Living + gastos generales
      { mes: '2027-01', cuentaId: 10, saldo: 500, distribucion: { '16,99': 100 } }, // sueldos: todo directo
      { mes: '2027-01', cuentaId: 11, saldo: 300, distribucion: { '16': 100 } }, // otra cuenta: no se toca
      { mes: '2027-01', cuentaId: 10, saldo: 70, distribucion: false }, // sin analítica: queda
    ];
    const r = sacarManoObraDirecta(apuntes, new Set([10]), new Set([16]));
    expect(r.directa.reduce((s, d) => s + d.monto, 0)).toBe(1100);
    expect(r.apuntes).toEqual([{ ...apuntes[0], distribucion: { '20': 40 } }, apuntes[2], apuntes[3]]);
  });
});

describe('periodosPresupuesto', () => {
  const datos: Record<string, { plan: number; real: number }> = { '2026-09': { plan: 100, real: 100 }, '2026-10': { plan: 100, real: 200 }, '2026-11': { plan: 300, real: 300 }, '2026-12': { plan: 900, real: 0 } };
  const del = (m: string) => datos[m] ?? { plan: 0, real: 0 };
  it('divide el total (no promedia los meses) y deja afuera el mes en curso', () => {
    // Promediar daría 150 en el trimestre; sobre el total es 500 / 400.
    expect(periodosPresupuesto('2026-12', '2026-11', del)).toEqual({ trimestre: 125, acumulado: 120 });
  });
  it('un mes ya cerrado entra completo', () => {
    expect(periodosPresupuesto('2026-10', '2026-10', del)).toEqual({ trimestre: 200, acumulado: 150 });
  });
  it('sin meses cerrados del período: null, aunque el anterior tenga datos', () => {
    expect(periodosPresupuesto('2027-01', '2026-12', del)).toEqual({ trimestre: null, acumulado: null });
    expect(periodosPresupuesto('2026-10', '2026-09', del)).toEqual({ trimestre: null, acumulado: 100 });
  });
});

describe('mesAMostrar', () => {
  it('cambia solo el mes en curso por el anterior, también en enero', () => {
    expect(mesAMostrar('2026-12', '2026-12')).toBe('2026-11');
    expect(mesAMostrar('2027-01', '2027-01')).toBe('2026-12');
    expect(mesAMostrar('2026-10', '2026-12')).toBe('2026-10');
  });
});
