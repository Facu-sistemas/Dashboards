import { describe, expect, it } from 'vitest';
import { armarControl, descripcionCodigo, feriadosEnLicencia, sinCeros } from './rrhh-planilla-exporta';

const columnas = [
  { label: 'Accidente', codigo: 6 },
  { label: 'Enfermedad', codigo: 3 },
  { label: 'Trámite', codigo: 29 },
  { label: 'Bombero', codigo: null },
];

const exporta = [
  { legajo: 3, codigo: 1, valor: 87.89 },
  { legajo: 3, codigo: 3, valor: 0 },
  { legajo: 3, codigo: 15, valor: 0 },
  { legajo: 4, codigo: 1, valor: 88 },
  { legajo: 4, codigo: 15, valor: 2 },
  { legajo: 4, codigo: 40, valor: 11 },
];

describe('M4: control por código', () => {
  const c = armarControl(exporta, columnas);
  it('suma por código y cuenta los legajos con valor, sin contar los 0', () => {
    expect(c.porCodigo.find((x) => x.codigo === 1)).toEqual({ codigo: 1, descripcion: 'Horas normales', total: 175.89, legajos: 2, filas: 2 });
    expect(c.porCodigo.find((x) => x.codigo === 15)).toMatchObject({ total: 2, legajos: 1, filas: 2 });
    expect(c.porCodigo.find((x) => x.codigo === 3)).toMatchObject({ total: 0, legajos: 0, filas: 1 });
  });
  it('va ordenado por código y cuenta legajos y filas totales', () => {
    expect(c.porCodigo.map((x) => x.codigo)).toEqual([1, 3, 15, 40]);
    expect(c.legajos).toBe(2);
    expect(c.filas).toBe(6);
  });
  it('describe los códigos de las columnas de licencia y los fijos', () => {
    expect(descripcionCodigo(6, columnas)).toBe('Accidente');
    expect(descripcionCodigo(11, columnas)).toBe('Presentismo');
    expect(descripcionCodigo(99, columnas)).toBe('Código 99');
  });
});

describe('M5: sin ceros', () => {
  it('saca las filas en 0 y deja el resto', () => {
    expect(sinCeros(exporta).map((e) => `${e.legajo}/${e.codigo}`)).toEqual(['3/1', '4/1', '4/15', '4/40']);
  });
});

describe('M7: feriado dentro de una licencia', () => {
  const base = { nombre: 'X', convenio: 'SOIVA' };
  it('lista solo a los que van a la EXPORTA y tienen feriado en licencia, por legajo', () => {
    const r = feriadosEnLicencia([
      { ...base, legajo: 704, enExporta: true, feriadosEnLicencia: [{ fecha: '2026-11-23', tipo: 'Accidente' }] },
      { ...base, legajo: 5, enExporta: true, feriadosEnLicencia: [] },
      { ...base, legajo: 597, enExporta: false, feriadosEnLicencia: [{ fecha: '2026-11-23', tipo: 'Licencia por maternidad' }] },
      { ...base, legajo: 40, enExporta: true, feriadosEnLicencia: [{ fecha: '2026-11-23', tipo: 'Vacaciones' }] },
    ]);
    expect(r.map((x) => x.legajo)).toEqual([40, 704]);
    expect(r[1]!.feriados).toEqual([{ fecha: '2026-11-23', licencia: 'Accidente' }]);
  });
});
