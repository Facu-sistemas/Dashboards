import { describe, expect, it } from 'vitest';
import { contarDiasLicenciaLarga, DIAS_LICENCIA_LARGA } from './rrhh-planilla';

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
