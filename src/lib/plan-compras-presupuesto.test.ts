import { describe, expect, it } from 'vitest';
import {
  presupuestoUnidades,
  pagoPresupuesto,
  type EntradaPresupuestoU,
  type CondicionPagoPresupuesto,
} from './plan-compras-presupuesto';

const entrada = (p: Partial<EntradaPresupuestoU>): EntradaPresupuestoU => ({
  stock: 0,
  ocLlegan: [],
  consumo: [],
  multiplo: 0,
  minimo: 0,
  seCompra: true,
  meses: p.consumo?.length ?? 0,
  ...p,
});

const cond = (p: Partial<CondicionPagoPresupuesto>): CondicionPagoPresupuesto => ({
  precio: 100,
  leadMeses: 0,
  mesesPago: 0,
  pctEmitir: 0,
  factorIva: 1,
  fraccion: 1,
  mesesHorizonte: 6,
  ...p,
});

const suma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('presupuestoUnidades', () => {
  it('poliol en lotes de 25: faltan 55 → se presupuestan 75', () => {
    const r = presupuestoUnidades(entrada({ consumo: [55], multiplo: 25 }));
    expect(r.unidades).toEqual([75]);
    expect(r.cierre).toEqual([20]);
  });

  it('el cierre anterior del mes 0 es el stock de hoy', () => {
    const r = presupuestoUnidades(entrada({ stock: 30, consumo: [55], multiplo: 25 }));
    expect(r.unidades).toEqual([25]);
    expect(r.cierre).toEqual([0]);
  });

  it('múltiplo de 7: faltan 10 → 14', () => {
    const r = presupuestoUnidades(entrada({ consumo: [10], multiplo: 7 }));
    expect(r.unidades).toEqual([14]);
    expect(r.cierre).toEqual([4]);
  });

  it('múltiplo de 7: faltan exactamente 14 → 14 (no agrega un lote de más)', () => {
    const r = presupuestoUnidades(entrada({ consumo: [14], multiplo: 7 }));
    expect(r.unidades).toEqual([14]);
  });

  it('múltiplo de 302: faltan 302 → 302 y faltan 303 → 604', () => {
    expect(presupuestoUnidades(entrada({ consumo: [302], multiplo: 302 })).unidades).toEqual([302]);
    expect(presupuestoUnidades(entrada({ consumo: [303], multiplo: 302 })).unidades).toEqual([604]);
    expect(presupuestoUnidades(entrada({ consumo: [1], multiplo: 302 })).unidades).toEqual([302]);
  });

  it('el sobrante del redondeo pasa al stock del mes siguiente', () => {
    const r = presupuestoUnidades(entrada({ stock: 0, consumo: [55, 55, 55], multiplo: 25 }));
    expect(r.unidades).toEqual([75, 50, 50]);
    expect(r.cierre).toEqual([20, 15, 10]);
  });

  it('un sobrante que cubre el mes siguiente deja ese mes en 0', () => {
    const r = presupuestoUnidades(entrada({ consumo: [10, 50, 50], multiplo: 100 }));
    expect(r.unidades).toEqual([100, 0, 100]);
    expect(r.cierre).toEqual([90, 40, 90]);
  });

  it('la OC que llega en el mes lo cubre → 0', () => {
    const r = presupuestoUnidades(entrada({ stock: 10, ocLlegan: [50], consumo: [55], multiplo: 25 }));
    expect(r.unidades).toEqual([0]);
    expect(r.cierre).toEqual([5]);
  });

  it('la OC cubre solo parte: se compra lo que falta llevado al lote', () => {
    const r = presupuestoUnidades(entrada({ stock: 0, ocLlegan: [0, 40], consumo: [0, 55], multiplo: 25 }));
    expect(r.unidades).toEqual([0, 25]);
    expect(r.cierre).toEqual([0, 10]);
  });

  it('mínimo más grande que lo que falta: se compra el mínimo', () => {
    const r = presupuestoUnidades(entrada({ consumo: [10], minimo: 100 }));
    expect(r.unidades).toEqual([100]);
    expect(r.cierre).toEqual([90]);
  });

  it('mínimo con lote: primero el lote, después el mínimo', () => {
    expect(presupuestoUnidades(entrada({ consumo: [10], multiplo: 25, minimo: 60 })).unidades).toEqual([60]);
    expect(presupuestoUnidades(entrada({ consumo: [70], multiplo: 25, minimo: 60 })).unidades).toEqual([75]);
  });

  it('el mínimo no aplica si no falta nada', () => {
    const r = presupuestoUnidades(entrada({ stock: 100, consumo: [10], minimo: 500 }));
    expect(r.unidades).toEqual([0]);
    expect(r.cierre).toEqual([90]);
  });

  it('múltiplo 0 → cantidad exacta', () => {
    const r = presupuestoUnidades(entrada({ stock: 3, consumo: [10.5, 2] }));
    expect(r.unidades[0]).toBeCloseTo(7.5, 9);
    expect(r.unidades[1]).toBeCloseTo(2, 9);
    expect(r.cierre[0]).toBeCloseTo(0, 9);
    expect(r.cierre[1]).toBeCloseTo(0, 9);
  });

  it('sin stock de seguridad: el cierre puede quedar exactamente en 0', () => {
    const r = presupuestoUnidades(entrada({ consumo: [50, 50], multiplo: 25 }));
    expect(r.unidades).toEqual([50, 50]);
    expect(r.cierre).toEqual([0, 0]);
  });

  it('seCompra=false → todo en 0 y el cierre baja con el consumo', () => {
    const r = presupuestoUnidades(entrada({ stock: 20, ocLlegan: [5], consumo: [55, 55], multiplo: 25, minimo: 100, seCompra: false }));
    expect(r.unidades).toEqual([0, 0]);
    expect(r.cierre).toEqual([-30, -85]);
  });

  it('decimales: 0,1 + 0,2 no agrega un lote de más', () => {
    const r1 = presupuestoUnidades(entrada({ consumo: [0.1 + 0.2], multiplo: 0.1 }));
    expect(r1.unidades[0]).toBeCloseTo(0.3, 9);
    const r2 = presupuestoUnidades(entrada({ consumo: [0.1 + 0.2], multiplo: 0.3 }));
    expect(r2.unidades[0]).toBeCloseTo(0.3, 9);
    const r3 = presupuestoUnidades(entrada({ stock: 0.1, ocLlegan: [0.2], consumo: [0.3], multiplo: 25 }));
    expect(r3.unidades).toEqual([0]);
  });

  it('devuelve tantos meses como se piden', () => {
    const r = presupuestoUnidades(entrada({ consumo: [1, 2, 3, 4], meses: 2 }));
    expect(r.unidades).toHaveLength(2);
    expect(r.cierre).toHaveLength(2);
  });
});

describe('presupuestoUnidades con stock de seguridad (pedido de Compras 31/12)', () => {
  it('suma la seguridad al cierre: consumo 100 + seguridad 30 − stock 50 = 80', () => {
    const r = presupuestoUnidades(entrada({ stock: 50, consumo: [100], seguridad: [30] }));
    expect(r.unidades).toEqual([80]);
    expect(r.cierre).toEqual([30]);
  });
  it('si el stock ya cubre consumo + seguridad, no compra', () => {
    expect(presupuestoUnidades(entrada({ stock: 200, consumo: [100], seguridad: [30] })).unidades).toEqual([0]);
  });
  it('la seguridad del mes anterior sirve para el mes siguiente: solo se repone lo consumido y la suba de seguridad', () => {
    const r = presupuestoUnidades(entrada({ stock: 0, consumo: [100, 100], seguridad: [30, 40] }));
    expect(r.unidades).toEqual([130, 110]);
    expect(r.cierre).toEqual([30, 40]);
  });
  it('con lote de compra redondea consumo + seguridad para arriba', () => {
    expect(presupuestoUnidades(entrada({ consumo: [55], seguridad: [10], multiplo: 25 })).unidades).toEqual([75]);
  });
  it('si no se compra, la seguridad no genera presupuesto', () => {
    expect(presupuestoUnidades(entrada({ consumo: [55], seguridad: [10], seCompra: false })).unidades).toEqual([0]);
  });
});

describe('pagoPresupuesto', () => {
  it('devuelve mesesHorizonte + 1 columnas (la última es «Posterior»)', () => {
    expect(pagoPresupuesto([], cond({ mesesHorizonte: 6 }))).toHaveLength(7);
    expect(pagoPresupuesto([1, 2], cond({ mesesHorizonte: 3 }))).toHaveLength(4);
  });

  it('pago al contado en la llegada: cae en el mismo mes', () => {
    const p = pagoPresupuesto([10, 0, 5], cond({ mesesHorizonte: 3 }));
    expect(p[0]).toBeCloseTo(1000, 6);
    expect(p[1]).toBeCloseTo(0, 6);
    expect(p[2]).toBeCloseTo(500, 6);
    expect(p[3]).toBeCloseTo(0, 6);
  });

  it('anticipado (100 % al emitir): se paga lead meses antes; lo vencido cae en el mes 0', () => {
    const p = pagoPresupuesto([0, 0, 10, 0, 0, 10], cond({ pctEmitir: 1, leadMeses: 3, mesesPago: 2 }));
    // mes 2 − 3 = −1 → columna 0; mes 5 − 3 = 2
    expect(p[0]).toBeCloseTo(1000, 6);
    expect(p[2]).toBeCloseTo(1000, 6);
    expect(suma(p)).toBeCloseTo(2000, 6);
  });

  it('20 % con la OC y saldo 2 meses antes de llegar (lead 3)', () => {
    const p = pagoPresupuesto([0, 0, 0, 0, 10, 0], cond({ pctEmitir: 0.2, leadMeses: 3, mesesPago: -2 }));
    expect(p[1]).toBeCloseTo(200, 6);
    expect(p[2]).toBeCloseTo(800, 6);
    expect(suma(p)).toBeCloseTo(1000, 6);
  });

  it('20 % con la OC y saldo 2 meses antes: lo que cae antes del mes 0 va al mes 0', () => {
    const p = pagoPresupuesto([10, 10], cond({ pctEmitir: 0.2, leadMeses: 3, mesesPago: -2, mesesHorizonte: 4 }));
    // mes 0: emisión −3, saldo −2 → todo a la columna 0; mes 1: emisión −2 → 0, saldo −1 → 0
    expect(p[0]).toBeCloseTo(2000, 6);
    expect(suma(p)).toBeCloseTo(2000, 6);
  });

  it('60 días (mesesPago 2): lo que pasa el horizonte va a «Posterior»', () => {
    const p = pagoPresupuesto([10, 10, 10, 10], cond({ mesesPago: 2, mesesHorizonte: 4 }));
    expect(p).toHaveLength(5);
    expect(p[0]).toBeCloseTo(0, 6);
    expect(p[1]).toBeCloseTo(0, 6);
    expect(p[2]).toBeCloseTo(1000, 6);
    expect(p[3]).toBeCloseTo(1000, 6);
    expect(p[4]).toBeCloseTo(2000, 6);
  });

  it('lo que cae justo en el mes mesesHorizonte va a «Posterior»', () => {
    const p = pagoPresupuesto([0, 0, 10], cond({ mesesPago: 1, mesesHorizonte: 3 }));
    expect(p[3]).toBeCloseTo(1000, 6);
  });

  it('IVA 1,21 y fracción 0,3', () => {
    const p = pagoPresupuesto([10], cond({ factorIva: 1.21, fraccion: 0.3, mesesHorizonte: 2 }));
    expect(p[0]).toBeCloseTo(363, 6);
    expect(suma(p)).toBeCloseTo(363, 6);
  });

  it('solo cuentan las unidades de los meses del horizonte', () => {
    const p = pagoPresupuesto([1, 1, 1, 100, 100, 100], cond({ mesesHorizonte: 3 }));
    expect(suma(p)).toBeCloseTo(300, 6);
  });

  it('el total es Σ unidades[k<n] × precio × factorIva × fracción', () => {
    const unidades = [75, 50, 0, 50, 25, 125, 300, 400];
    const c = cond({ precio: 37.5, leadMeses: 2, mesesPago: 1, pctEmitir: 0.3, factorIva: 1.21, fraccion: 0.3, mesesHorizonte: 6 });
    const p = pagoPresupuesto(unidades, c);
    const esperado = suma(unidades.slice(0, 6)) * 37.5 * 1.21 * 0.3;
    expect(p).toHaveLength(7);
    expect(suma(p)).toBeCloseTo(esperado, 6);
  });
});
