import { describe, expect, it } from 'vitest';
import { categoriaPlan, filaDesdePlan, mesReferencia } from './inventario-desde-plan';
import type { FilaInsumo } from './plan-compras-mp-tipos';

const base = (o: Partial<FilaInsumo>): FilaInsumo =>
  ({
    productId: 1, nombre: 'X', categoria: 'Telas', tipo: 'Materia Prima', origen: 'Local', clase: 'A', costo: 100, unidad: 'Metros',
    stock: 50, ocEnCamino: 10, consumo: [5, 20, 20], ocEmitir: [3, 0, 0], ocEmitirPesos: [300, 200, 100, 999], consumoHistorico: 40,
    seguridadU: 10, puntoPedidoU: 25, maximo: 45, motivoInmovilizado: '', sobraPesos: 0, stockPesos: 5000, estado: 'En rango', ...o,
  }) as FilaInsumo;

describe('inventario desde el plan', () => {
  it('mes de referencia: salta el mes en curso si es parcial', () => {
    expect(mesReferencia({ meses: [{ factor: 0.4 }, { factor: 1 }] as never })).toBe(1);
    expect(mesReferencia({ meses: [{ factor: 1 }] as never })).toBe(0);
  });

  it('reventa lleva el prefijo en la categoría', () => {
    expect(categoriaPlan({ tipo: 'Reventa', categoria: 'Almohadas' })).toBe('Reventa / Almohadas');
    expect(categoriaPlan({ tipo: 'Materia Prima', categoria: 'Telas' })).toBe('Telas');
  });

  it('pasa los campos de la política y el inmovilizado', () => {
    const r = filaDesdePlan(base({ estado: 'Exceso', motivoInmovilizado: 'Se absorbe consumiendo', sobraPesos: 1200 }), 1, 4);
    expect(r.g).toBe('ex');
    expect(r.m).toBe('abs');
    expect(r.im).toBe(1200);
    expect(r.c1).toBe(20); // 1 mes de consumo (máximo de política − punto de pedido)
    expect(r.pos).toBe(60);
    expect(r.oc).toBe(1000);
    expect(r.c3).toBe(600); // OC a emitir en los próximos 3 meses
    expect(r.id).toBe((10 + 20 / 2) * 100);
    expect(r.cr).toBe(40 * 100 * 3);
    expect(r.cob).toBe(2.5);
    expect(r.un).toBe('m');
  });

  it('bajo seguridad (las dos variantes) es ss y sin movimiento cuenta en smv', () => {
    expect(filaDesdePlan(base({ estado: 'Bajo seguridad · cubierto con OC' }), 0, 4).g).toBe('ss');
    const r = filaDesdePlan(base({ estado: 'Sin consumo', motivoInmovilizado: 'Sin movimiento 3+ meses', sobraPesos: 5000 }), 0, 4);
    expect(r.g).toBe('sc');
    expect(r.smv).toBe(5000);
  });
});
