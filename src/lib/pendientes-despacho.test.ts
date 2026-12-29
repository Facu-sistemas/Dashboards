import { describe, expect, it } from 'vitest';
import { ajusteEntregadoDeMas, asignarStockFifo, estadoDeLinea, opDeLinea, type LineaPendienteBase, type OpAbierta } from './pendientes-despacho';

const l = (id: number, pendiente: number, confirmacion: string, o: Partial<LineaPendienteBase> = {}): LineaPendienteBase => ({ id, productoId: 1, confirmacion, porAprobar: false, pendiente, ...o });

describe('asignación virtual FIFO del stock', () => {
  it('stock 8, pedidos de 5 y 7: 5 al primero, 3 + 4 faltantes al segundo', () => {
    const r = asignarStockFifo([l(2, 7, '2026-12-02 10:00:00'), l(1, 5, '2026-12-01 10:00:00')], new Map([[1, 8]]));
    expect(r.map((x) => [x.id, x.disponible, x.falta])).toEqual([[1, 5, 0], [2, 3, 4]]);
    expect(r.map(estadoDeLinea)).toEqual(['Disponible', 'Parcial']);
  });
  it('un pedido por aprobar no le saca stock a uno confirmado posterior', () => {
    const r = asignarStockFifo([l(1, 5, '2026-12-01 10:00:00', { porAprobar: true }), l(2, 5, '2026-12-02 10:00:00')], new Map([[1, 5]]));
    expect(r.find((x) => x.id === 2)!.disponible).toBe(5);
    expect(r.find((x) => x.id === 1)!.disponible).toBe(0);
  });
  it('no mezcla variantes y sin stock falta todo', () => {
    const r = asignarStockFifo([l(1, 4, '2026-12-01 10:00:00'), l(2, 4, '2026-12-01 10:00:00', { productoId: 2 })], new Map([[2, 10]]));
    expect(r.map((x) => x.disponible)).toEqual([0, 4]);
    expect(estadoDeLinea(r[0]!)).toBe('Falta fabricar');
  });
});

describe('líneas entregadas de más', () => {
  it('restan de la tarjeta lo que netea la variante; sin negativos no hay ajuste', () => {
    const stock = new Map([[1, 10]]);
    expect(ajusteEntregadoDeMas([{ productoId: 1, pendiente: 5, ue: 0.5 }, { productoId: 1, pendiente: -2, ue: 0.5 }], stock)).toEqual({ pendiente: -1, disponible: -1 });
    expect(ajusteEntregadoDeMas([{ productoId: 1, pendiente: 5, ue: 1 }], stock)).toEqual({ pendiente: 0, disponible: 0 });
  });
});

describe('OP de referencia', () => {
  const op = (nombre: string, origen: string, fecha: string | null): OpAbierta => ({ nombre, origen, fecha, productoId: 1 });
  const hoy = '2026-12-29';
  it('prefiere la del pedido, aunque esté vencida, a la de reposición', () => {
    expect(opDeLinea('S10', 1, [op('A', 'OP/1', '2026-12-30'), op('B', 'OP/2 - S10', '2026-12-20')], hoy)).toEqual({ estado: 'vencida', fecha: '2026-12-20', nombre: 'B', vinculo: 'pedido' });
  });
  it('2100 es sin planificar; la OP de otro pedido no se ofrece; S1 no coincide con S10', () => {
    expect(opDeLinea('S10', 1, [op('A', 'S10', '2100-01-01')], hoy).estado).toBe('sin-planificar');
    expect(opDeLinea('S1', 1, [op('A', 'S10', '2026-12-30')], hoy).estado).toBe('sin-op');
  });
  it('sin OP propia usa la de la variante', () => {
    expect(opDeLinea('S10', 1, [op('A', '', '2026-12-30')], hoy)).toMatchObject({ estado: 'planificada', vinculo: 'variante' });
  });
});
