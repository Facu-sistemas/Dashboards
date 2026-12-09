import { describe, expect, it } from 'vitest';
import { armarExporta, contarDiasLicenciaLarga, DIAS_LICENCIA_LARGA, type PlanillaRow } from './rrhh-planilla';

describe('M2: licencia larga', () => {
  it('son 3 o más días hábiles completos', () => {
    expect(DIAS_LICENCIA_LARGA).toBe(3);
  });
  it('suma accidente, enfermedad y cualquier otra licencia', () => {
    expect(contarDiasLicenciaLarga({ Accidente: 9 })).toBe(9);
    expect(contarDiasLicenciaLarga({ 'Baja por enfermedad': 2, Tramite: 1 })).toBe(3);
  });
  it('no cuenta vacaciones, sin goce, maternidad ni lo que se paga como horas normales', () => {
    expect(
      contarDiasLicenciaLarga({
        Vacaciones: 10,
        'Licencia por maternidad': 5,
        'Banco de horas': 2,
        'Días compensatorios': 1,
        'Tiempo personal pagado': 1,
        'Horas extra': 1,
      })
    ).toBe(0);
  });
  it('sin licencias da 0', () => {
    expect(contarDiasLicenciaLarga({})).toBe(0);
  });
});

/** Fila mínima para armar la EXPORTA: solo lo que lee `armarExporta`. */
function fila(parcial: Partial<PlanillaRow> & { legajo: number }): PlanillaRow {
  return { convenio: 'SOIVA', enExporta: true, normalesHs: 0, incidencias: {}, extrasHs: 0, presentismo: null, viaticoDias: null, ...parcial } as PlanillaRow;
}

describe('EXPORTA (M5 y M6)', () => {
  it('manda los códigos de horas aunque valgan 0 y el resto solo si tienen valor', () => {
    const e = armarExporta([fila({ legajo: 10, normalesHs: 88, presentismo: 20, viaticoDias: 11 })]);
    expect(e.map((x) => `${x.codigo}=${x.valor}`)).toEqual(['1=88', '3=0', '6=0', '11=20', '15=0', '29=0', '40=11']);
  });
  it('no manda presentismo ni viático en 0 (no son códigos de horas)', () => {
    const e = armarExporta([fila({ legajo: 10, normalesHs: 88, presentismo: 0, viaticoDias: 0 })]);
    expect(e.map((x) => x.codigo)).toEqual([1, 3, 6, 15, 29]);
  });
  it('Madereros: el presentismo de 10 va como 1 y el viático no corresponde', () => {
    const e = armarExporta([fila({ legajo: 5, convenio: 'MADEREROS', normalesHs: 88, presentismo: 10 })]);
    expect(e.find((x) => x.codigo === 11)?.valor).toBe(1);
    expect(e.some((x) => x.codigo === 40)).toBe(false);
  });
  it('un viático con decimales no se exporta', () => {
    const e = armarExporta([fila({ legajo: 10, normalesHs: 88, viaticoDias: 10.5 })]);
    expect(e.some((x) => x.codigo === 40)).toBe(false);
  });
  it('licencias con código: enfermedad 3, accidente 6, trámite 29 y las demás solo con valor', () => {
    const e = armarExporta([fila({ legajo: 10, incidencias: { enfermedad: 8.8, matrimonio: 0, fallecimiento: 17.6 } })]);
    expect(e.find((x) => x.codigo === 3)?.valor).toBe(8.8);
    expect(e.find((x) => x.codigo === 23)?.valor).toBe(17.6);
    expect(e.some((x) => x.codigo === 21)).toBe(false);
  });
  it('sale ordenada por legajo y después por código, y deja afuera a los que no van a la EXPORTA', () => {
    const e = armarExporta([
      fila({ legajo: 30, normalesHs: 1, extrasHs: 2 }),
      fila({ legajo: 7, normalesHs: 1, presentismo: 20 }),
      fila({ legajo: 99, enExporta: false, normalesHs: 50 }),
    ]);
    expect(e.some((x) => x.legajo === 99)).toBe(false);
    expect(e.map((x) => x.legajo)).toEqual([...e.map((x) => x.legajo)].sort((a, b) => a - b));
    const del7 = e.filter((x) => x.legajo === 7).map((x) => x.codigo);
    expect(del7).toEqual([...del7].sort((a, b) => a - b));
  });
});
