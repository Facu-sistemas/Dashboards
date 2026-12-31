import { describe, expect, it } from 'vitest';
import { calcularMotor, type EntradaInsumo, type ParametrosMotor, type PoliticaInsumo } from './plan-compras-motor';
import politica from '@/data/plan-compras-politica.json';
import type { ProveedorPago } from './plan-compras-motor';
import fixture from './__fixtures__/plan-compras-motor.json';

// El motor tiene que dar lo mismo que la planilla Presupuesto_MP_Escenarios_v8 con las mismas entradas (691 insumos, corte 17/12/2026).
const prm: ParametrosMotor = {
  drivers: fixture.drivers as Record<string, number[]>,
  produccionHistorica: fixture.produccionHistorica,
  mesesHistoria: 4,
  diasQuedan: 14,
  semanasPorMes: 52 / 12,
  leadTimeDias: { Local: 14, Brasil: 40, China: 90, 'China c/ respaldo local': 90 },
  seguridadSemanas: { Local: { A: 1, B: 2, C: 4 }, Brasil: { A: 4, B: 4, C: 4 }, China: { A: 6, B: 6, C: 6 }, 'China c/ respaldo local': { A: 2, B: 2, C: 4 } },
  claseAHasta: 0.8,
  claseBHasta: 0.95,
  pago: politica.pago,
};
const porNombre = new Map((politica.insumos as PoliticaInsumo[]).map((p) => [p.n, p]));
const tablaProv = new Map((politica.proveedores as (ProveedorPago & { n: string })[]).map((p) => [p.n, p]));
const entradas: EntradaInsumo[] = fixture.insumos.map((f) => {
  const pol = porNombre.get(f.n)!;
  return { pol, costo: f.costo, stock: f.stock, ocLlegan: f.oc as [number, number, number, number], consumoHistorico: f.al, proveedor: tablaProv.get(pol.p ?? ''), ocPago: { pagada: f.ac, dias: f.ad, iva: f.ae } };
});
const out = calcularMotor(entradas, prm);
const cerca = (a: number, b: number) => Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(b));

describe('motor de compras de MP vs planilla', () => {
  it('cruza todos los insumos con su política', () => {
    expect(entradas.every((e) => e.pol)).toBe(true);
  });
  it('coeficiente, clase, seguridad y estado', () => {
    fixture.insumos.forEach((f, i) => {
      expect(cerca(out[i]!.coeficiente, f.coef), `coef ${f.n}`).toBe(true);
      expect(out[i]!.clase, `clase ${f.n}`).toBe(f.clase);
      expect(cerca(out[i]!.seguridadSem, f.seg), `seg ${f.n}`).toBe(true);
      expect(out[i]!.estado, `estado ${f.n}`).toBe(f.estado);
    });
  });
  it('consumo, compra al llegar y OC a emitir mes a mes', () => {
    fixture.insumos.forEach((f, i) => {
      f.cons.forEach((v, k) => expect(cerca(out[i]!.consumo[k]!, v), `consumo ${f.n} mes ${k}`).toBe(true));
      f.compra.forEach((v, k) => expect(cerca(out[i]!.compra[k]!, v), `compra ${f.n} mes ${k}`).toBe(true));
      f.oce.forEach((v, k) => expect(cerca(out[i]!.ocEmitir[k]!, v), `oc a emitir ${f.n} mes ${k}`).toBe(true));
    });
  });
});

// Salvedad pedida por Compras (29/12/2026): a los químicos importados (Wanhua) se les cambia el «−30 días» de la planilla por 90 días contados desde la OC (con lead time 90 = se paga al llegar), así que su plazo y su pago
// ya no coinciden con ella a propósito. Se los deja afuera de estas dos comparaciones.
const sinAjusteCompras = (f: { dias: number }) => f.dias >= 0; // en la planilla esos insumos tienen plazo negativo

describe('pago en $ vs planilla', () => {
  it('tipo de compra, plazo y % al emitir', () => {
    fixture.insumos.forEach((f, i) => {
      if (!sinAjusteCompras(f)) return;
      expect(out[i]!.compraTipo, `tipo ${f.n}`).toBe(f.tipo);
      expect(cerca(out[i]!.diasPago, f.dias), `dias ${f.n}`).toBe(true);
      expect(cerca(out[i]!.pctEmitir, f.fo), `fo ${f.n}`).toBe(true);
    });
  });
  it('pago de cada mes', () => {
    fixture.insumos.forEach((f, i) => sinAjusteCompras(f) && f.pago.forEach((v, k) => expect(cerca(out[i]!.pago[k]!, v), `pago ${f.n} mes ${k}: ${out[i]!.pago[k]} vs ${v}`).toBe(true)));
  });
});

describe('alerta de quiebre vs planilla', () => {
  it('meses cubiertos y alerta', () => {
    fixture.insumos.forEach((f, i) => {
      const x = f as typeof f & { gz: number; ha: string };
      expect(out[i]!.mesesCubiertos, `meses cubiertos ${f.n}`).toBe(x.gz);
      expect(out[i]!.alertaQuiebre, `alerta ${f.n}`).toBe(x.ha);
    });
  });
});

describe('stock al cierre vs planilla', () => {
  it('stock proyectado de cada mes', () => {
    fixture.insumos.forEach((f, i) => {
      const x = f as typeof f & { sc: number[] };
      x.sc.forEach((v, k) => expect(cerca(out[i]!.stockCierre[k]!, v), `stock cierre ${f.n} mes ${k}: ${out[i]!.stockCierre[k]} vs ${v}`).toBe(true));
    });
  });
});

describe('excepciones cargadas en la web', () => {
  const i = fixture.insumos.findIndex((f) => f.clase === 'A' && f.seg > 0);
  const conExc = (pol: Partial<PoliticaInsumo>) => calcularMotor(entradas.map((e, k) => (k === i ? { ...e, pol: { ...e.pol, ...pol } } : e)), prm)[i]!;
  it('semanas de seguridad fijas cambian seguridad y punto de pedido, no la clase', () => {
    const s = conExc({ sg: 10 });
    expect(s.seguridadSem).toBe(10);
    expect(s.clase).toBe(out[i]!.clase);
    expect(s.puntoPedidoU).toBeGreaterThan(out[i]!.puntoPedidoU);
  });
  it('clase fija cambia la clase de ese insumo y la seguridad de la matriz', () => {
    const s = conExc({ cf: 'C' });
    expect(s.clase).toBe('C');
    const abast = s.abastecimiento;
    expect(s.seguridadSem).toBe(prm.seguridadSemanas[abast].C);
  });
  it('no toca a los demás insumos', () => {
    const todos = calcularMotor(entradas.map((e, k) => (k === i ? { ...e, pol: { ...e.pol, cf: 'C' as const, sg: 3 } } : e)), prm);
    todos.forEach((s, k) => { if (k !== i) expect(s.clase, fixture.insumos[k]!.n).toBe(out[k]!.clase); });
  });
});

describe('presupuesto en menos sale de las mismas unidades que la pestaña −', () => {
  it('pesos en − = unidades en − (total del mes × %, redondeado para arriba) × costo, sin IVA', () => {
    const conPct = entradas.map((e) => ({ ...e, pctMenos: 0.3, ocLlegan: [0, 0, 0, 0] as [number, number, number, number] }));
    const res = calcularMotor(conPct, prm);
    let probados = 0;
    res.forEach((s, i) => {
      const e = conPct[i]!;
      if (!s.presupuesto.some((u) => u > 0)) return;
      // El pago cuenta las compras de los 13 meses del horizonte (los meses 14 en adelante quedan afuera).
      const uMenos = s.presupuesto.slice(0, 13).map((u) => Math.min(u, Math.ceil(u * 0.3 - 1e-9)));
      const esperado = uMenos.reduce((a, u) => a + u, 0) * e.costo;
      const total = s.presupuestoPagoMenos.reduce((a, v) => a + v, 0);
      expect(cerca(total, esperado), `${e.pol.n}: ${total} vs ${esperado}`).toBe(true);
      probados++;
    });
    expect(probados).toBeGreaterThan(50);
  });
  it('las OC ya emitidas van con el % de su proveedor y la compra nueva con el del principal (caso VIVO NEGRO)', () => {
    // OC de un proveedor 100 % en menos; el principal tiene 20 %.
    const conOc = entradas.map((e) => ({ ...e, pctMenos: 0.2, ocLlegan: [0, 9, 0, 0] as [number, number, number, number], ocLleganMenos: [0, 9, 0, 0] }));
    const res = calcularMotor(conOc, prm);
    let probados = 0;
    res.forEach((s, i) => {
      const n = conOc[i]!.pol.n;
      expect(s.ocLleganMenos[1], n).toBe(9);
      for (let k = 0; k < 13; k++) {
        const nueva = Math.max(0, s.presupuesto[k]! - (k < 4 ? conOc[i]!.ocLlegan[k]! : 0));
        const esperado = Math.min(nueva, Math.ceil(nueva * 0.2 - 1e-9)) + (k === 1 ? 9 : 0);
        expect(s.presupuestoUMenos[k], `${n} mes ${k}`).toBe(esperado);
      }
      probados++;
    });
    expect(probados).toBeGreaterThan(50);
  });
  it('IVA: importación sin IVA, presupuesto (−) sin IVA, el resto con IVA (también las OC emitidas)', () => {
    const conOc = entradas.map((e) => ({ ...e, pctMenos: 0.3, ocLlegan: [5, 3, 0, 0] as [number, number, number, number], ocPago: { pagada: 0, dias: 0, iva: 0 } }));
    const res = calcularMotor(conOc, prm);
    let imp = 0, local = 0;
    res.forEach((s, i) => {
      const n = conOc[i]!.pol.n;
      const sumaMas = s.presupuestoPagoMas.reduce((a, v) => a + v, 0);
      const sumaMenos = s.presupuestoPagoMenos.reduce((a, v) => a + v, 0);
      const sinIva = s.presupuestoPagoSinIva.reduce((a, v) => a + v, 0);
      const masSinIva = sinIva - sumaMenos;
      const f = s.compraTipo === 'Importación' ? 1 : 1 + prm.pago.iva;
      if (masSinIva <= 0) return;
      expect(cerca(sumaMas, masSinIva * f), `${n}: ${sumaMas} vs ${masSinIva * f}`).toBe(true);
      if (s.compraTipo === 'Importación') imp++; else local++;
    });
    expect(imp).toBeGreaterThan(0);
    expect(local).toBeGreaterThan(0);
  });
  it('las OC ya emitidas también van al costo del producto, no al precio de la OC (pedido de Compras 31/12)', () => {
    const conOc = entradas.map((e) => ({ ...e, pctMenos: 0.3, ocLlegan: [5, 3, 0, 0] as [number, number, number, number], precioOc: e.costo * 0.5, ocPago: { pagada: 0, dias: 0, iva: 0 } }));
    const res = calcularMotor(conOc, prm);
    let probados = 0;
    res.forEach((s, i) => {
      const e = conOc[i]!;
      if (!(e.costo > 0)) return;
      const esperado = s.presupuesto.slice(0, 13).reduce((a, u) => a + u, 0) * e.costo;
      const total = s.presupuestoPagoSinIva.reduce((a, v) => a + v, 0);
      expect(cerca(total, esperado), `${e.pol.n}: ${total} vs ${esperado}`).toBe(true);
      probados++;
    });
    expect(probados).toBeGreaterThan(50);
  });
});
