import { describe, expect, it } from 'vitest';
import { asignarInicios, dentroDeMeta, estadisticas, grupoVacio, agregarTramo, metaDias, percentilDeHistograma, sumarGrupos, cumpleMeta, type Salida, type Tramo } from './demora-logistica';

const d = (n: number) => `2026-03-${String(n).padStart(2, '0')}`;
const base = '2026-01-01';

function grupoDe(tramos: Tramo[]) {
  const g = grupoVacio();
  for (const t of tramos) agregarTramo(g, t);
  return g;
}
const salida = (id: number, dia: number, cantidad: number, demandaDia: number | null, aCliente = true): Salida => ({ id, fecha: d(dia), cantidad, aCliente, demanda: demandaDia === null ? null : d(demandaDia) });

describe('LOG 05 · asignarInicios (casos de aceptación del informe)', () => {
  it('stock previo: 30 disponibles el día 1, pedido el 10, salen el 12 → 2 días, no 11', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(1), cantidad: 30 }], salidas: [salida(1, 12, 30, 10)] });
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ dias: 2, fuente: 'demanda', inicio: d(10) });
  });

  it('falta parcial: pedido 50 el día 1, 30 disponibles el 1 y 20 el 3, salen 50 el 5 → 3,20 días', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(1), cantidad: 30 }, { fecha: d(3), cantidad: 20 }], salidas: [salida(1, 5, 50, 1)] });
    const e = estadisticas(grupoDe(t));
    expect(e.promedio).toBeCloseTo(3.2, 10);
    expect(t.map((x) => [x.cantidad, x.dias])).toEqual([[30, 4], [20, 2]]);
  });

  it('remitos parciales: salen 30 el día 2 y 20 el 6 → 1,80 días', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(1), cantidad: 30 }, { fecha: d(3), cantidad: 20 }], salidas: [salida(1, 2, 30, 1), salida(2, 6, 20, 1)] });
    expect(estadisticas(grupoDe(t)).promedio).toBeCloseTo(1.8, 10);
  });

  it('reventa con pedido previo: pedido el 1, contenedor disponible el 17, despacho el 22 → 5 días, no 21', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(17), cantidad: 10 }], salidas: [salida(1, 22, 10, 1)] });
    expect(t[0]).toMatchObject({ dias: 5, fuente: 'disponibilidad' });
  });

  it('reventa con stock previo: ingreso el 1, pedido el 28, despacho el 31 → 3 días, no 30', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(1), cantidad: 10 }], salidas: [salida(1, 31, 10, 28)] });
    expect(t[0]!.dias).toBe(3);
  });

  it('no doble asignación: stock 10, dos pedidos de 8, ingreso de 6 dos días después → 8 + 2 al inicio, 6 recién en el segundo ingreso', () => {
    const t = asignarInicios({
      stockInicial: 10,
      inicioHistoria: d(1),
      llegadas: [{ fecha: d(5), cantidad: 6 }],
      salidas: [salida(1, 3, 8, 1), salida(2, 7, 8, 1)],
    });
    expect(t.map((x) => [x.salida, x.cantidad, x.inicio])).toEqual([
      [1, 8, d(1)],
      [2, 2, d(1)],
      [2, 6, d(5)],
    ]);
  });

  it('cruce de mes: inicio el 29/10 y remito el 3/11 → 5 días', () => {
    const t = asignarInicios({ stockInicial: 5, inicioHistoria: '2026-10-01', llegadas: [], salidas: [{ id: 1, fecha: '2026-11-03', cantidad: 5, aCliente: true, demanda: '2026-10-29' }] });
    expect(t[0]!.dias).toBe(5);
  });

  it('misma fecha = 0 días', () => {
    const t = asignarInicios({ stockInicial: 1, inicioHistoria: base, llegadas: [], salidas: [salida(1, 10, 1, 10)] });
    expect(t[0]!.dias).toBe(0);
  });

  it('dos relojes: pedido el 1, stock apto el 20, despacho el 24 → LOG 05 = 4 días (el pedido a remito sería 23)', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(20), cantidad: 1 }], salidas: [{ id: 1, fecha: d(24), cantidad: 1, aCliente: true, demanda: d(1) }] });
    expect(t[0]!.dias).toBe(4);
  });

  it('despacho sin pedido vinculado: no calculable, nunca cero', () => {
    const t = asignarInicios({ stockInicial: 3, inicioHistoria: base, llegadas: [], salidas: [salida(1, 5, 3, null)] });
    expect(t[0]).toMatchObject({ dias: null, motivo: 'sin-pedido' });
    const e = estadisticas(grupoDe(t));
    expect(e.promedio).toBeNull();
    expect(e.calculables).toBe(0);
    expect(e.despachadas).toBe(3);
  });

  it('sin stock reconstruido: lo que no cierra queda no calculable y la cobertura lo muestra', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(1), cantidad: 4 }], salidas: [salida(1, 5, 5, 1)] });
    expect(t.map((x) => [x.cantidad, x.motivo ?? 'ok'])).toEqual([[4, 'ok'], [1, 'sin-stock-reconstruido']]);
    expect(estadisticas(grupoDe(t)).cobertura).toBeCloseTo(80, 10);
  });

  it('una llegada posterior al despacho no lo abastece', () => {
    const t = asignarInicios({ stockInicial: 0, inicioHistoria: base, llegadas: [{ fecha: d(9), cantidad: 5 }], salidas: [salida(1, 5, 5, 1)] });
    expect(t[0]).toMatchObject({ dias: null, motivo: 'disponibilidad-posterior' });
  });

  it('las salidas que no son a cliente consumen unidades pero no generan tramos', () => {
    const t = asignarInicios({
      stockInicial: 0,
      inicioHistoria: base,
      llegadas: [{ fecha: d(1), cantidad: 5 }, { fecha: d(4), cantidad: 5 }],
      salidas: [salida(1, 2, 5, null, false), salida(2, 6, 5, 3)],
    });
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ inicio: d(4), dias: 2 });
  });
});

describe('LOG 05 · estadísticas', () => {
  it('ponderación: 9.000 K con media 3,4 y 1.000 NK con media 7,8 → general 3,84, no 5,60', () => {
    const k = grupoVacio();
    agregarTramo(k, { cantidad: 9000, dias: 3.4 });
    const nk = grupoVacio();
    agregarTramo(nk, { cantidad: 1000, dias: 7.8 });
    expect(estadisticas(sumarGrupos([k, nk])).promedio).toBeCloseTo(3.84, 10);
  });

  it('dispersión: 3 unidades con 0 días y 1 con 4 → media 1, desvío poblacional √3', () => {
    const g = grupoVacio();
    agregarTramo(g, { cantidad: 3, dias: 0 });
    agregarTramo(g, { cantidad: 1, dias: 4 });
    const e = estadisticas(g);
    expect(e.promedio).toBe(1);
    expect(e.desvio).toBeCloseTo(Math.sqrt(3), 10);
  });

  it('cobertura: 100 unidades, 95 calculables y 5 sin inicio → 95 % y 5 excepciones', () => {
    const g = grupoVacio();
    agregarTramo(g, { cantidad: 95, dias: 2 });
    agregarTramo(g, { cantidad: 5, dias: null, motivo: 'sin-pedido' });
    const e = estadisticas(g);
    expect(e.cobertura).toBe(95);
    expect(e.noCalculables).toBe(5);
    expect(e.promedio).toBe(2);
  });

  it('distribución: 3 unidades con 0 d, 1 con 4 d y 1 con 11 d → 60/20/0/20 %, P50 = 0, P90 = 11, máx. = 11, suma 100 %', () => {
    const g = grupoVacio();
    agregarTramo(g, { cantidad: 3, dias: 0 });
    agregarTramo(g, { cantidad: 1, dias: 4 });
    agregarTramo(g, { cantidad: 1, dias: 11 });
    const e = estadisticas(g);
    expect(e.distribucion.slice(0, 4)).toEqual([60, 20, 0, 20]);
    expect(e.distribucion.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
    expect(e.maximo).toBe(11);
    const h = { 0: 3, 4: 1, 11: 1 };
    expect(percentilDeHistograma(h, 0.5)).toBe(0);
    expect(percentilDeHistograma(h, 0.9)).toBe(11);
  });

  it('extremo: una unidad válida con más de 60 días se cuenta en su rango, el máximo y la media', () => {
    const g = grupoVacio();
    agregarTramo(g, { cantidad: 9, dias: 1 });
    agregarTramo(g, { cantidad: 1, dias: 125 });
    const e = estadisticas(g);
    expect(e.extremas).toBe(1);
    expect(e.maximo).toBe(125);
    expect(e.promedio).toBeCloseTo(13.4, 10);
    expect(e.distribucion[6]).toBeCloseTo(10, 10);
  });

  it('metas: el límite exacto cumple, por encima no', () => {
    expect(cumpleMeta(3.5, metaDias('todos'))).toBe('cumple');
    expect(cumpleMeta(3.51, metaDias('todos'))).toBe('no-cumple');
    expect(cumpleMeta(3, metaDias('kanban'))).toBe('cumple');
    expect(cumpleMeta(4.01, metaDias('no-kanban'))).toBe('no-cumple');
    expect(cumpleMeta(null, 3.5)).toBe('sin-dato');
  });

  it('dentro del objetivo: unidades con días ≤ meta sobre calculables', () => {
    expect(dentroDeMeta({ 0: 6, 3: 2, 4: 2 }, 3.5)).toBe(80);
    expect(dentroDeMeta({}, 3.5)).toBeNull();
  });
});

describe('LOG 05 · conciliación con la reconstrucción FIFO de noviembre (informe del 24/12)', () => {
  it('caso control Corona WH/OUT/21032: 8 unidades disponibles el 20/11 y 145 el 24/11 con pedido del 17/11 = 32 unidades-día = 0,209 días', () => {
    const tramos = asignarInicios({
      stockInicial: 0,
      inicioHistoria: '2026-01-01',
      llegadas: [
        { fecha: '2026-11-20', cantidad: 8 },
        { fecha: '2026-11-24', cantidad: 145 },
      ],
      salidas: [{ id: 1, fecha: '2026-11-24', cantidad: 153, aCliente: true, demanda: '2026-11-17' }],
    });
    const g = grupoDe(tramos);
    expect(g.s).toBe(32);
    expect(g.calculables).toBe(153);
    expect(estadisticas(g).promedio).toBeCloseTo(0.2092, 3);
  });

  it('una salida a cliente que no es despacho del indicador (devolución a proveedor) igual consume la cola: no deja unidades viejas fantasma al frente', () => {
    const llegadas = [
      { fecha: '2026-10-01', cantidad: 10 },
      { fecha: '2026-11-20', cantidad: 5 },
    ];
    const conConsumo = asignarInicios({
      stockInicial: 0,
      inicioHistoria: '2026-01-01',
      llegadas,
      salidas: [
        { id: 1, fecha: '2026-10-05', cantidad: 10, aCliente: false, demanda: null },
        { id: 2, fecha: '2026-11-24', cantidad: 5, aCliente: true, demanda: '2026-10-02' },
      ],
    });
    expect(grupoDe(conConsumo).s).toBe(20); // inicio 20/11 → 4 días × 5 unidades
    const sinConsumo = asignarInicios({ stockInicial: 0, inicioHistoria: '2026-01-01', llegadas, salidas: [{ id: 2, fecha: '2026-11-24', cantidad: 5, aCliente: true, demanda: '2026-10-02' }] });
    expect(grupoDe(sinConsumo).s).toBeGreaterThan(100); // sin consumir, atiende con las 10 unidades de octubre
  });

  it('el orden dentro del mismo día lo da la hora del movimiento, no el id', () => {
    const tramos = asignarInicios({
      stockInicial: 0,
      inicioHistoria: '2026-01-01',
      llegadas: [
        { fecha: '2026-11-03', t: '2026-11-03 18:00:00', cantidad: 1 },
        { fecha: '2026-11-02', t: '2026-11-02 12:00:00', cantidad: 1 },
      ],
      salidas: [
        { id: 9, fecha: '2026-11-05', t: '2026-11-05 10:00:00', cantidad: 1, aCliente: true, demanda: '2026-11-01' },
        { id: 1, fecha: '2026-11-05', t: '2026-11-05 15:00:00', cantidad: 1, aCliente: true, demanda: '2026-11-01' },
      ],
    });
    expect(tramos.find((t) => t.salida === 9)?.dias).toBe(3); // sale primero (10:00) y se lleva la unidad del 2/11
    expect(tramos.find((t) => t.salida === 1)?.dias).toBe(2);
  });
});
