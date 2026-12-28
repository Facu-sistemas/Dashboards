import { describe, expect, it } from 'vitest';
import { filasSinPedido } from './stock-sin-pedido';

const p = (id: number, stock: number, valor: number) => ({ id, nombre: `P${id}`, categoria: 'Reventa / Mesas', stock, valor });

describe('filasSinPedido', () => {
  it('descuenta los pedidos pendientes y valúa solo lo que queda', () => {
    const r = filasSinPedido([p(1, 10, 1000)], new Map([[1, { kanban: false, pendiente: 4 }]]));
    expect(r).toEqual([{ id: 1, nombre: 'P1', categoria: 'Reventa / Mesas', unidades: 6, valor: 600 }]);
  });

  it('deja afuera los Kanban y los que el pedido cubre por completo', () => {
    const politica = new Map([
      [1, { kanban: true, pendiente: 0 }],
      [2, { kanban: false, pendiente: 20 }],
    ]);
    expect(filasSinPedido([p(1, 10, 1000), p(2, 10, 1000)], politica)).toEqual([]);
  });

  it('ordena de mayor a menor valor', () => {
    expect(filasSinPedido([p(1, 1, 10), p(2, 1, 50)], new Map()).map((x) => x.id)).toEqual([2, 1]);
  });
});
