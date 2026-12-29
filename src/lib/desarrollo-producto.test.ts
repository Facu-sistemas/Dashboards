import { describe, expect, it } from 'vitest';
import { ahorroMejora, avanceProyecto, cambiaElAhorro, corteDelMes, resumenMejoras, resumenProyectos, vencimientoEtapa, type Mejora, type Proyecto } from './desarrollo-producto';

// 100 días: las etapas vencen a los 20, 40, 60, 80 y 100 días.
const proy = (x: Partial<Proyecto> = {}): Proyecto => ({ id: 'p', nombre: 'P', responsable: '', inicio: '2026-01-01', objetivo: '2026-04-11', etapas: {}, cancelado: null, notas: '', ...x });
const mej = (x: Partial<Mejora> = {}): Mejora => ({ id: 'm', descripcion: 'M', tipo: 'mp', fecha: '2026-03-10', productos: [{ id: 1, nombre: 'A' }], costoAntes: 1000, costoDespues: 900, notas: '', cargadoPor: 'x', validadoPor: 'y', validadoEn: '2026-03-11', ...x });

describe('corteDelMes', () => {
  it('hoy, fin de mes o nada', () => {
    expect(corteDelMes('2026-12', '2026-12-29')).toBe('2026-12-29');
    expect(corteDelMes('2026-02', '2026-12-29')).toBe('2026-02-28');
    expect(corteDelMes('2027-01', '2026-12-29')).toBeNull();
  });
});

describe('avance de proyectos', () => {
  it('reparte los vencimientos por el % de cada etapa', () => {
    expect(vencimientoEtapa(proy(), 20)).toBe('2026-01-21');
    expect(vencimientoEtapa(proy(), 100)).toBe('2026-04-11');
  });
  it('recién arrancado no se mide', () => {
    expect(avanceProyecto(proy(), '2026-01-10')).toMatchObject({ cumplimiento: null, estado: 'en_termino' });
  });
  it('atrasado: terminó diseño y ya debía el prototipo', () => {
    expect(avanceProyecto(proy({ etapas: { diseno: '2026-01-20' } }), '2026-02-15')).toEqual({ real: 20, esperado: 40, cumplimiento: 50, estado: 'atrasado' });
  });
  it('adelantado no pasa de 100', () => {
    expect(avanceProyecto(proy({ etapas: { prototipo: '2026-01-20' } }), '2026-01-25').cumplimiento).toBe(100);
  });
  it('no mira etapas terminadas después del corte', () => {
    expect(avanceProyecto(proy({ etapas: { diseno: '2026-02-20' } }), '2026-01-31').cumplimiento).toBe(0);
  });
  it('lanzado cuenta solo en su año; cancelado no cuenta', () => {
    const l = proy({ etapas: { lanzado: '2026-04-01' } });
    expect(avanceProyecto(l, '2026-12-31').cumplimiento).toBe(100);
    expect(avanceProyecto(l, '2027-01-31').cumplimiento).toBeNull();
    expect(avanceProyecto(proy({ cancelado: '2026-02-01' }), '2026-03-01').cumplimiento).toBeNull();
  });
  it('promedia los medibles', () => {
    const r = resumenProyectos([proy({ etapas: { diseno: '2026-01-20' } }), proy({ etapas: { prototipo: '2026-02-01' } }), proy({ inicio: '2026-02-10', objetivo: '2026-12-01' })], '2026-02-15');
    expect(r).toEqual({ valor: 75, medidos: 2, atrasados: 1, enCurso: 3, lanzadosAnio: 0 });
    expect(resumenProyectos([], '2026-02-15').valor).toBeNull();
  });
});

describe('ahorro', () => {
  const fab = [
    { producto: 1, fecha: '2026-03-09', cantidad: 50 },
    { producto: 1, fecha: '2026-03-10', cantidad: 10 },
    { producto: 2, fecha: '2026-03-15', cantidad: 7 },
    { producto: 1, fecha: '2026-04-02', cantidad: 5 },
  ];
  it('cuenta desde el cambio, hasta el corte y solo sus productos', () => {
    expect(ahorroMejora(mej(), fab, '2026-03-31')).toEqual({ unidades: 10, ahorro: 1000 });
    expect(ahorroMejora(mej(), fab, '2026-12-31')).toEqual({ unidades: 15, ahorro: 1500 });
  });
  it('una mejora de un año anterior suma solo lo fabricado en el año', () => {
    expect(ahorroMejora(mej({ fecha: '2025-06-01' }), [{ producto: 1, fecha: '2025-12-31', cantidad: 9 }, ...fab], '2026-03-31').unidades).toBe(60);
  });
  it('separa validadas de pendientes', () => {
    expect(resumenMejoras([mej(), mej({ validadoPor: null })], fab, '2026-03-31')).toEqual({ validado: 1000, pendiente: 1000, validadas: 1, pendientes: 1 });
    expect(resumenMejoras([mej({ validadoPor: null })], fab, '2026-03-31').validado).toBeNull();
  });
  it('detecta los cambios que obligan a validar de nuevo', () => {
    expect(cambiaElAhorro(mej(), mej({ descripcion: 'otra' }))).toBe(false);
    expect(cambiaElAhorro(mej(), mej({ costoDespues: 800 }))).toBe(true);
  });
});
