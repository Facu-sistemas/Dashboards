import { describe, expect, it } from 'vitest';
import { diasEntre, fueraDePlazo, pedidosDeOrigen, resumir, type OrdenPlazo } from './produccion-plazo';

const o: OrdenPlazo = { mo: 'MO1', pedido: 'S1', producto: 'Sillón', familia: 'sillones', fechaPedido: '2026-10-01', cierre: '2026-11-15', dias: 45, cant: 2 };

describe('plazo de producción', () => {
  it('toma los pedidos del origen e ignora reposiciones', () => {
    expect(pedidosDeOrigen('S16550, S16551')).toEqual(['S16550', 'S16551']);
    expect(pedidosDeOrigen('OP/00012')).toEqual([]);
    expect(pedidosDeOrigen(false)).toEqual([]);
  });
  it('el máximo exacto cumple y un día más no', () => {
    expect(diasEntre('2026-10-01', '2026-11-15')).toBe(45);
    const r = resumir([o, { ...o, dias: 46, cant: 3 }, { ...o, familia: 'colchones', dias: 21, cant: 1 }]);
    expect(r).toEqual({ sillones: { total: 5, fuera: 3 }, colchones: { total: 1, fuera: 1 } });
    expect(fueraDePlazo([o])).toEqual([]);
  });
});
