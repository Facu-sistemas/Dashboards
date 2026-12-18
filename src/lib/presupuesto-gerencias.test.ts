import { describe, expect, it } from 'vitest';
import { GERENCIAS, agruparPorGerencia } from './presupuesto-gerencias';

describe('presupuesto por gerencia', () => {
  it('ningún área está en dos gerencias', () => {
    const todas = GERENCIAS.flatMap((g) => g.areas);
    expect(new Set(todas).size).toBe(todas.length);
  });

  it('reparte las áreas conocidas y deja las desconocidas aparte', () => {
    const r = agruparPorGerencia([{ clave: 'DISEÑO' }, { clave: 'COMERCIAL' }, { clave: 'COMPRAS' }, { clave: 'NUEVA' }]);
    expect(r.find((x) => x.gerencia.clave === 'COMERCIAL')!.areas.map((a) => a.clave)).toEqual(['DISEÑO', 'COMERCIAL']);
    expect(r.find((x) => x.gerencia.clave === 'ADMINISTRACION')!.areas.map((a) => a.clave)).toEqual(['COMPRAS']);
    expect(r.sinGerencia!.map((a) => a.clave)).toEqual(['NUEVA']);
  });
});
