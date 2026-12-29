import { describe, expect, it } from 'vitest';
import historico from '@/data/rrhh-rotacion-historico.json';
import { acumularRotacion, mesDesdeLegajos, motivoBaja, serieRotacion, type EmpleadoRotacion, type MesHistorico, anualRotacion } from './rrhh-rotacion';

const e = (ingreso: string | null, egreso: string | null = null, motivo: EmpleadoRotacion['motivo'] = 'Voluntaria'): EmpleadoRotacion => ({ id: 1, nombre: 'x', sector: '', ingreso, egreso, motivo: egreso ? motivo : null });
const H = historico as MesHistorico[];
const HOY = '2026-12-29';
const mes = (m: string) => {
  const s = serieRotacion(Number(m.slice(3)), HOY, [], H);
  const i = Number(m.slice(0, 2)) - 1;
  return { ...s[i]!, acumulado: acumularRotacion(s.slice(0, i + 1))!.indice };
};

describe('histórico de RRHH (docs/indice-rotacion-para-facu.md, punto 7)', () => {
  // La planilla da de alta a los 4 dueños en 01/2025; por pedido de RRHH acá cuentan desde 01/2023: hasta 12/2024 la dotación tiene 4 más.
  it.each([
    // mes, inicio, altas, bajas, cierre, índice, acumulado
    ['01/2023', 117, 0, 1, 116, 0.9, 0.9],
    ['10/2023', 130, 0, 10, 120, 8.0, 25.6],
    ['01/2024', 119, 0, 11, 108, 8.8, 8.8],
    ['01/2025', 117, 0, 2, 115, 1.7, 1.7],
    ['07/2025', 129, 0, 4, 125, 2.4, 12.8],
    ['05/2026', 125, 0, 1, 124, 0, 6.3],
    ['10/2026', 128, 0, 4, 124, 3.2, 13.5],
    ['12/2026', 125, 0, 3, 122, 2.4, 15.9],
  ])('%s', (m, inicio, altas, bajas, cierre, ind, acum) => {
    const r = mes(m);
    expect(r).toMatchObject({ dotInicio: inicio, altas, bajas, dotFin: cierre, fuente: 'rrhh' });
    expect(r.indice).toBeCloseTo(ind, 1);
    expect(r.acumulado).toBeCloseTo(acum, 1);
  });
  it('sin el ajuste de los dueños da exactamente los índices anuales de la planilla', () => {
    const original = H.map((h) => (h.mes < '2025-01' ? { ...h, dotInicio: h.dotInicio - 4, dotFin: h.dotFin - 4 } : h.mes === '2025-01' ? { ...h, dotInicio: h.dotInicio - 4, altas: 4 } : h));
    const anual = (a: number) => acumularRotacion(serieRotacion(a, HOY, [], original))!;
    expect([2023, 2024, 2025, 2026].map((a) => [anual(a).bajasIndice, anual(a).promedio.toFixed(1), anual(a).indice.toFixed(1)])).toEqual([
      [36, '123.6', '29.1'],
      [27, '106.1', '25.5'],
      [26, '122.5', '21.2'],
      [20, '125.6', '15.9'],
    ]);
  });
  it('48 meses que cierran y encadenan', () => {
    expect(H).toHaveLength(48);
    H.forEach((h, i) => {
      expect(h.dotInicio + h.altas - h.bajas).toBe(h.dotFin);
      if (i) expect(h.dotInicio).toBe(H[i - 1]!.dotFin);
    });
  });
});

describe('cálculo desde Odoo (2027 en adelante)', () => {
  it('inicio + altas − bajas = fin; el que entra el día 1 es alta y el que sale el último día es baja del mes', () => {
    const emps = [e(null), e('2027-01-01'), e('2020-01-01', '2027-01-31'), e('2027-02-01'), e(null, '2026-12-31')];
    expect(mesDesdeLegajos(emps, '2027-01', '2027-03-15')).toMatchObject({ dotInicio: 2, altas: 1, bajas: 1, dotFin: 2 });
    expect(mesDesdeLegajos(emps, '2027-02', '2027-03-15')).toMatchObject({ dotInicio: 2, altas: 1, bajas: 0, dotFin: 3 });
  });
  it('jubilaciones y pases a efectivo son bajas pero no cuentan en el índice', () => {
    const s = serieRotacion(2027, '2027-02-10', [e(null), e(null, '2027-01-10', 'Jubilación'), e(null, '2027-01-11', 'Pase a efectivo'), e(null, '2027-01-12')], H);
    expect(s[0]).toMatchObject({ bajas: 3, bajasIndice: 1, promedio: 2.5, indice: 40, fuente: 'odoo' });
    expect(s[2]).toBeNull();
  });
  it('años sin histórico quedan vacíos', () => {
    expect(serieRotacion(2022, HOY, [e(null)], H).every((m) => m === null)).toBe(true);
  });
  it('motivos', () => {
    expect(['Renuncia', 'RENUNCIA POR JUBILAC', 'Abandono de trabajo', 'Fin de Período de Prueba', 'Despido sin Causa', 'Acuerdo de partes', 'Fin contrato pasantía', 'Pase a efectivo', 'Bajas otras causales'].map(motivoBaja)).toEqual([
      'Voluntaria', 'Jubilación', 'Voluntaria', 'Período de prueba', 'Despido', 'Acuerdo de partes', 'Fin de pasantía', 'Pase a efectivo', 'Otras',
    ]);
  });
});

describe('evolutivo anual', () => {
  it('da un índice por año con datos, igual al acumulado de sus meses', () => {
    const historico = [
      { mes: '2024-01', dotInicio: 100, altas: 0, bajas: 2, dotFin: 98 },
      { mes: '2025-01', dotInicio: 98, altas: 2, bajas: 1, dotFin: 99, motivos: { Jubilación: 1 } },
    ];
    const r = anualRotacion([2023, 2024, 2025], '2026-12-29', [], historico);
    expect(r.map((a) => [a.anio, a.meses, a.bajasIndice])).toEqual([[2024, 1, 2], [2025, 1, 0]]);
    expect(r[0]!.indice).toBeCloseTo((2 / 99) * 100);
  });
});
