import { describe, expect, it } from 'vitest';
import { acumularRotacion, mesDesdeLegajos, motivoBaja, serieRotacion, type EmpleadoRotacion } from './rrhh-rotacion';

const e = (ingreso: string | null, egreso: string | null = null): EmpleadoRotacion => ({ id: 1, nombre: 'x', sector: '', ingreso, egreso, motivo: egreso ? 'Renuncia' : null });

describe('rotación de personal', () => {
  it('ejemplo de RRHH: 125 al inicio, 3 bajas, 122 al final = 2,4 %', () => {
    const s = serieRotacion(2026, '2026-12-29', [], [{ mes: '2026-12', dotInicio: 125, altas: 0, bajas: 3, dotFin: 122 }]);
    expect(s[11]).toMatchObject({ promedio: 123.5, fuente: 'rrhh', enCurso: true });
    expect(s[11]!.indice).toBeCloseTo(2.43, 2);
  });
  it('inicio + altas − bajas = fin; el que entra el día 1 es alta y el que sale el último día es baja del mes', () => {
    const emps = [e(null), e('2027-01-01'), e('2020-01-01', '2027-01-31'), e('2027-02-01'), e(null, '2026-12-31')];
    expect(mesDesdeLegajos(emps, '2027-01', '2027-03-15')).toMatchObject({ dotInicio: 2, altas: 1, bajas: 1, dotFin: 2 });
    expect(mesDesdeLegajos(emps, '2027-02', '2027-03-15')).toMatchObject({ dotInicio: 2, altas: 1, bajas: 0, dotFin: 3 });
  });
  it('sin dato: meses futuros y anteriores a Odoo; desde 2027 manda Odoo aunque haya histórico', () => {
    const h = [{ mes: '2027-01', dotInicio: 9, altas: 0, bajas: 0, dotFin: 9 }];
    expect(serieRotacion(2025, '2027-02-10', [e(null)], h).every((m) => m === null)).toBe(true);
    const s = serieRotacion(2027, '2027-02-10', [e(null)], h);
    expect(s[0]).toMatchObject({ dotInicio: 1, fuente: 'odoo' });
    expect(s[2]).toBeNull();
  });
  it('acumulado = bajas del año / promedio de las dotaciones', () => {
    const s = serieRotacion(2027, '2027-02-28', [e(null), e(null), e(null, '2027-02-10')], []);
    const a = acumularRotacion(s)!;
    expect(a).toMatchObject({ bajas: 1, promedio: 2.75 });
    expect(a.indice).toBeCloseTo((1 / 2.75) * 100);
  });
  it('motivos de Odoo', () => {
    expect(['Fin de Período de Prueba', 'Despido con Causa', 'Jubilación', 'Abandono de trabajo'].map(motivoBaja)).toEqual(['Fin de prueba', 'Despido', 'Jubilación', 'Otras']);
  });
});
