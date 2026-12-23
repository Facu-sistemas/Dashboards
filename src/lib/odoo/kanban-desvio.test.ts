import { describe, expect, it } from 'vitest';
import { desvioKanban } from './kanban-desvio';

const p = (o: Partial<Parameters<typeof desvioKanban>[0][number]>) => ({ id: 1, nombre: 'P', costoUnitario: 10_000, costoOrigen: 'capas de valoración' as const, stock: 0, pronostico: 0, puntoPedido: 0, nivelMaximo: 0, planificadaAtrasada: 0, ...o });

describe('desvioKanban', () => {
  it('prueba 1: A sobre el máximo y B bajo el punto de pedido suman, no se compensan', () => {
    const d = desvioKanban([p({ id: 1, nivelMaximo: 100, puntoPedido: 50, stock: 120, pronostico: 120 }), p({ id: 2, puntoPedido: 40, nivelMaximo: 90, stock: 20, pronostico: 20 })]);
    expect(d.fisica.sobre).toBe(200_000);
    expect(d.fisica.falta).toBe(200_000);
    expect(d.fisica.total).toBe(400_000);
  });
  it('prueba 2: entre el punto de pedido y el máximo no hay desvío; una OP que empuja sobre el máximo aparece solo en la foto proyectada', () => {
    const d = desvioKanban([p({ nivelMaximo: 100, puntoPedido: 40, stock: 70, pronostico: 130 })]);
    expect(d.fisica.total).toBe(0);
    expect(d.proyectada.sobreU).toBe(30);
    expect(d.proyectada.sobre).toBe(300_000);
  });
  it('sin costo no se valoriza y se cuenta aparte', () => {
    const d = desvioKanban([p({ costoUnitario: null, costoOrigen: 'sin dato', nivelMaximo: 10, puntoPedido: 5, stock: 20, pronostico: 20 })]);
    expect(d.fisica.total).toBe(0);
    expect(d.fisica.sobreU).toBe(10);
    expect(d.sinCosto).toEqual({ productos: 1, unidades: 10 });
  });
});
