import { describe, expect, it } from 'vitest';
import { explicarCeldaSerie, explicarPolitica, explicarTotalFila } from './plan-compras-explicacion';
import type { FilaInsumo, PlanMes } from './plan-compras-mp-tipos';

const meses = ['2027-01', '2027-02', '2027-03'].map((mes, i) => ({ mes, etiqueta: ['Ene 27', 'Feb 27', 'Mar 27'][i], factor: 1 })) as unknown as PlanMes[];
const precio = { proveedor: 'Prov', precio: 10, moneda: 'ARS', precioArs: 10, de: 'Costo Odoo' };
const f = {
  productId: 1, nombre: 'ALMOHADA X', unidad: 'Unidades', metodo: 'Coeficiente', driver: 'Prod Colchones', coeficiente: 2, consumoHistorico: 80, consumoHistoricoMeses: [15, 20, 25, 20],
  stock: 100, ocLlegan: [0, 0, 0, 0], ocLista: [], ocEnCamino: 0, costo: 5, seguridadSemanas: 2, leadTimeDias: 30, multiplo: 0, minimoCompra: 0,
  consumo: [40, 50, 60, 60], compra: [0, 30, 60], respaldo: [0, 0, 0], stockCierre: [60, 40, 40], ocEmitir: [60, 60, 0], pago: [0, 0, 0],
  compraPesos: [0, 300, 600], ocEmitirPesos: [600, 600, 0], ocLleganPesos: [0, 0, 0], precioPrincipal: precio, precioRespaldo: null,
  fuentes: { coeficiente: { de: 'Calculado', detalle: '' }, multiplo: { de: 'Calculado', detalle: '' }, minimoCompra: { de: 'Calculado', detalle: '' } },
  compraTipo: '+', diasPago: 30, pctEmitir: 0, faltaPesos: 0, sobraPesos: 0, motivoInmovilizado: '', puntoPedidoU: 90, maximo: 150, seguridadU: 20, estado: 'En rango', stockPesos: 500,
} as unknown as FilaInsumo;
const ctx = { meses, tipoCambioUsd: 1000, historia: { meses: ['2026-08', '2026-09', '2026-10', '2026-11'], colchonesPorMes: [10, 10, 10, 10], sillonesPorMes: [0, 0, 0, 0] } };

describe('explicación de celdas', () => {
  it('consumo: coeficiente × driver', () => {
    const t = explicarCeldaSerie(f, 'consumoU', 1, ctx);
    expect(t).toContain('Feb 27');
    expect(t).toContain('2 × 25 = 50');
    expect(t).toContain('• Ago 26: consumió 15 u · colchones producidos: 10');
    expect(t).toContain('• Nov 26: consumió 20 u');
    expect(t).toContain('Total: 80 u · colchones producidos: 40');
    expect(t).toContain('80 ÷ 40');
  });
  it('consumo en $: unidades × costo', () => {
    expect(explicarCeldaSerie(f, 'consumoP', 1, ctx)).toContain('50 u × $5 = $250');
  });
  it('compra: muestra el redondeo y el total', () => {
    const t = explicarCeldaSerie(f, 'compraU', 1, ctx);
    expect(t).toContain('Compra = 30');
  });
  it('stock al cierre: la suma completa', () => {
    expect(explicarCeldaSerie(f, 'stockCierreU', 1, ctx)).toContain('60 + 0 − 50 + 30 = 40');
  });
  it('OC a emitir: junta las compras corridas un lead time', () => {
    const t = explicarCeldaSerie(f, 'ocEmitirU', 0, ctx);
    expect(t).toContain('OC a emitir = 60');
  });
  it('total y política', () => {
    expect(explicarTotalFila(f, [{ etiqueta: 'Ene 27', valor: 1 }, { etiqueta: 'Feb 27', valor: 2 }], (x) => String(x), 'Total')).toContain('Total = 3');
    expect(explicarPolitica(f, 'stockP', 3)).toContain('$500');
  });
});

describe('explicación del presupuesto', () => {
  const fp = { ...f, multiplo: 25, presupuesto: [0, 0, 75], presupuestoCierre: [60, 10, 25], pctEmitir: 0.3, diasPago: -60, leadTimeDias: 90, condicionPago: 'Pago sobre la OC de Prov en Odoo.' } as unknown as FilaInsumo;
  it('unidades: consumo − (cierre anterior + OC), al lote', () => {
    const t = explicarCeldaSerie(fp, 'presupuestoU', 1, ctx);
    expect(t).toContain('Compra nueva: consumo proyectado 50 + seguridad 0 − (stock al cierre del mes anterior 60 + OC que llegan 0) = sobran 10');
    expect(t).toContain('Alcanza con lo que hay');
    const t2 = explicarCeldaSerie(fp, 'presupuestoU', 2, ctx);
    expect(t2).toContain('de a 25 (Calculado)');
    expect(t2).toContain('Compra nueva = 75 u');
    expect(t2).toContain('Presupuesto = OC 0 + compra nueva 75 = 75 u');
  });
  it('con seguridad: la suma a la compra nueva y explica de dónde sale', () => {
    const t = explicarCeldaSerie({ ...fp, presupuestoSeguridad: [0, 20, 0] } as FilaInsumo, 'presupuestoU', 1, ctx);
    expect(t).toContain('Stock de seguridad al cierre de');
    expect(t).toContain('consumo proyectado 50 + seguridad 20 − (stock al cierre del mes anterior 60 + OC que llegan 0) = faltan 10');
  });
  it('sin lote y por unidad: a enteros', () => {
    const t = explicarCeldaSerie({ ...fp, multiplo: 0 } as FilaInsumo, 'presupuestoU', 2, ctx);
    expect(t).toContain('redondeado para arriba a unidades enteras');
  });
  it('pesos: condición mixta en meses y de dónde sale', () => {
    const t = explicarCeldaSerie(fp, 'presupuestoP', 0, ctx);
    expect(t).toContain('30 % al emitir la OC (lead time 90 días = 3 meses antes de la llegada) y el resto 60 días antes de la llegada (2 meses antes)');
    expect(t).toContain('De dónde sale: Pago sobre la OC de Prov en Odoo.');
    expect(t).toContain('OC ya emitidas que se pagan este mes: $0');
  });
  it('pesos: todo al llegar no habla de anticipo', () => {
    const t = explicarCeldaSerie({ ...fp, pctEmitir: 0, diasPago: 0 } as FilaInsumo, 'presupuestoP', 1, ctx);
    expect(t).toContain('Condición del proveedor: todo al llegar.');
  });
});

describe('presupuesto ($) por pestaña', () => {
  // 7 u en enero, 30 % en menos: en menos 3 u (2,1 redondeado para arriba), en más 4 u. Costo $5, al llegar.
  const fm = { ...f, presupuesto: [7, 0, 0], presupuestoCierre: [0, 0, 0], ocLlegan: [0, 0, 0, 0], pctEmitir: 0, diasPago: 0, leadTimeDias: 30, pctMenos: 0.3,
    presupuestoPagoMenos: [15, 0, 0, 0], presupuestoPagoMas: [24.2, 0, 0, 0], presupuestoPagoOc: [0, 0, 0, 0] } as unknown as FilaInsumo;
  it('en menos explica solo las unidades en menos, sin IVA', () => {
    const t = explicarCeldaSerie(fm, 'presupuestoP', 0, { ...ctx, parte: 'menos' as const });
    expect(t).toContain('en menos (sin factura)');
    expect(t).toContain('(3 × $5)');
    expect(t).toContain('Total en menos = OC $0 + compra nueva $15 = $15 sin IVA');
  });
  it('en más explica el resto, con IVA', () => {
    const t = explicarCeldaSerie(fm, 'presupuestoP', 0, { ...ctx, parte: 'mas' as const });
    expect(t).toContain('(4 × $5)');
    expect(t).toContain('× 1,21 (IVA 21 %)');
    expect(t).toContain('= $24 con IVA');
  });
  it('las OC ya emitidas muestran unidades × costo y el IVA (en más) o sin IVA (en menos)', () => {
    const fo = { ...fm, presupuestoOcUMas: [10, 0, 0, 0], presupuestoOcUMenos: [4, 0, 0, 0], presupuestoPagoMas: [84.7, 0, 0, 0], presupuestoPagoMenos: [35, 0, 0, 0] } as unknown as FilaInsumo;
    const mas = explicarCeldaSerie(fo, 'presupuestoP', 0, { ...ctx, parte: 'mas' as const });
    expect(mas).toContain('10 u × $5 (costo del producto en Odoo, no el precio de la OC) = $50 sin IVA × 1,21 (IVA 21 %) = $61');
    const menos = explicarCeldaSerie(fo, 'presupuestoP', 0, { ...ctx, parte: 'menos' as const });
    expect(menos).toContain('4 u × $5 (costo del producto en Odoo, no el precio de la OC) = $20 sin IVA (en menos no lleva IVA)');
    const imp = explicarCeldaSerie({ ...fo, compraTipo: 'Importación' } as FilaInsumo, 'presupuestoP', 0, { ...ctx, parte: 'mas' as const });
    expect(imp).toContain('= $50 sin IVA (importación: no lleva IVA)');
  });
});

describe('condición de pago de la parte en menos', () => {
  const fm = { ...f, presupuesto: [7, 0, 0], presupuestoCierre: [0, 0, 0], ocLlegan: [0, 0, 0, 0], pctEmitir: 0, diasPago: 20, leadTimeDias: 30, pctMenos: 0.3,
    diasPagoMenos: 0, pctEmitirMenos: 0, condicionPago: '«PROVEEDORES - 20 dias» de Frontera Living.', condicionPagoMenos: '«PROVEEDORES - Contado» de la empresa Presupuesto.',
    presupuestoPagoMenos: [15, 0, 0, 0], presupuestoPagoMas: [0, 24.2, 0, 0], presupuestoPagoOc: [0, 0, 0, 0] } as unknown as FilaInsumo;
  it('en menos usa el término de la empresa Presupuesto', () => {
    const t = explicarCeldaSerie(fm, 'presupuestoP', 0, { ...ctx, parte: 'menos' as const });
    expect(t).toContain('todo al llegar');
    expect(t).toContain('De dónde sale: «PROVEEDORES - Contado» de la empresa Presupuesto.');
    expect(t).toContain('Total en menos = OC $0 + compra nueva $15 = $15 sin IVA');
  });
  it('en más sigue con el de Frontera Living', () => {
    const t = explicarCeldaSerie(fm, 'presupuestoP', 0, { ...ctx, parte: 'mas' as const });
    expect(t).toContain('De dónde sale: «PROVEEDORES - 20 dias» de Frontera Living.');
  });
});
