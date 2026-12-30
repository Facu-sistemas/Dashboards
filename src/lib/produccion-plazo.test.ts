import { describe, expect, it } from 'vitest';
import { calcularLimites, diasEntre, fueraDePlazo, pedidosDeOrigen, resumir, type OrdenPlazo } from './produccion-plazo';
import type { FilaEntrega, MesEntrega } from './pedido-remito';

const o: OrdenPlazo = { mo: 'MO1', pedido: 'S1', producto: 'Sillón', familia: 'sillones', fechaPedido: '2026-11-01', cierre: '2026-12-02', dias: 31, cant: 2 };
const fila = (familia: FilaEntrega['familia'], hist: Record<string, number>): FilaEntrega => ({ id: 1, nombre: 'x', familia, sub: '', kanban: false, hist });
const entregas: MesEntrega[] = [
  { mes: '2026-11', filas: [fila('sillones', { 20: 1 }), fila('colchones', { 8: 1 })] },
  // Sillones: (10 × 1 + 18 × 3) ÷ 4 = 16. Colchones sin remitos en diciembre.
  { mes: '2026-12', filas: [fila('sillones', { 10: 1, 18: 3 })] },
];

describe('plazo de producción', () => {
  it('toma los pedidos del origen e ignora reposiciones', () => {
    expect(pedidosDeOrigen('S16550, S16551')).toEqual(['S16550', 'S16551']);
    expect(pedidosDeOrigen('OP/00012')).toEqual([]);
    expect(pedidosDeOrigen(false)).toEqual([]);
  });
  it('el límite es el promedio ponderado del mes más 15 días en sillones y 10 en colchones', () => {
    const l = calcularLimites(['2026-11', '2026-12'], entregas);
    expect(l['2026-12']!.sillones).toEqual({ promedio: 16, mesPromedio: '2026-12', dias: 31 });
    expect(l['2026-11']!.colchones).toEqual({ promedio: 8, mesPromedio: '2026-11', dias: 18 });
  });
  it('sin remitos en el mes usa el último mes anterior que tenga, nunca uno posterior', () => {
    expect(calcularLimites(['2026-12'], entregas)['2026-12']!.colchones).toEqual({ promedio: 8, mesPromedio: '2026-11', dias: 18 });
    expect(calcularLimites(['2026-10'], entregas)['2026-10']).toEqual({ sillones: null, colchones: null });
  });
  it('el límite exacto cumple y un día más no; cada orden usa el límite de su mes', () => {
    expect(diasEntre('2026-11-01', '2026-12-02')).toBe(31);
    const l = calcularLimites(['2026-11', '2026-12'], entregas);
    const deNoviembre = { ...o, cierre: '2026-11-20', dias: 32, cant: 5 };
    const r = resumir([o, { ...o, dias: 32, cant: 3 }, deNoviembre, { ...o, familia: 'colchones', dias: 19, cant: 1 }], l);
    expect(r).toEqual({ sillones: { total: 10, fuera: 3 }, colchones: { total: 1, fuera: 1 } });
    expect(fueraDePlazo([o, deNoviembre], l)).toEqual([]);
  });
});
