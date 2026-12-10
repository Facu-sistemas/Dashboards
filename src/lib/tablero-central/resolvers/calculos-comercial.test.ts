import { describe, expect, it } from 'vitest';
import { desvioFacturacion, difAbsolutaPorCategoria, indiceMixConstante, indiceMixDelPeriodo, objetivoProrrateado, razon, totalEquivalente } from './calculos-comercial';

describe('calculos comerciales', () => {
  it('total equivalente', () => {
    expect(totalEquivalente(100, 30, 3)).toBe(110);
    expect(totalEquivalente(100, 30, 3, 110, 55)).toBe(112);
  });
  it('razon', () => {
    expect(razon(10, 4)).toBe(2.5);
    expect(razon(10, 0)).toBeNull();
  });
  it('objetivo prorrateado', () => {
    expect(objetivoProrrateado(200, 10, 20)).toBe(100);
    expect(objetivoProrrateado(200, 0, 0)).toBe(0);
  });
  it('índice a mix constante: el ejemplo de octubre 2026 de Gerencia', () => {
    const octubre = [
      { nombre: 'sillones', plan: 1000, objetivoPesos: 500_750_100, ticketReal: 553_380 },
      { nombre: 'colchones', plan: 9000, objetivoPesos: 1_517_041_800, ticketReal: 179_947 },
      { nombre: 'block', plan: 2644, objetivoPesos: 21_449_450, ticketReal: 10_862 },
      { nombre: 'reventa', plan: 500, objetivoPesos: 25_776_500, ticketReal: 32_771 },
    ];
    const r = indiceMixConstante(octubre);
    expect(r.objetivo).toBe(2_065_017_850);
    expect(r.real).toBe(2_218_007_628);
    expect(r.indice! * 100).toBeCloseTo(107.41, 2);
  });
  it('índice a mix constante: una categoría sin ventas no cuenta de ningún lado', () => {
    const r = indiceMixConstante([
      { nombre: 'a', plan: 10, objetivoPesos: 1000, ticketReal: 110 },
      { nombre: 'b', plan: 10, objetivoPesos: 1000, ticketReal: null },
    ]);
    expect(r.indice).toBeCloseTo(1.1);
    expect(r.afuera).toEqual(['b']);
    expect(indiceMixConstante([]).indice).toBeNull();
  });
  it('índice del período: suma mes a mes y deja afuera los meses sin ventas', () => {
    const cat = (neto: number[], unidades: number[]) => ({ neto, unidades, facturado: [], listaImporte: [], listaUnidades: [] });
    const cero = [0, 0];
    const data = {
      real: { categoriasAdm: { sillones: cat([220, 0], [2, 0]), colchones: cat([45, 120], [5, 10]), block: cat(cero, cero), reventa: cat(cero, cero) } },
      objetivo: { planVenta: { sillones: [10, 10], colchones: [100, 50], block: cero, reventa: cero }, sillonesPesos: [1000, 1000], colchonesPesos: [1000, 500], blockPesos: cero, reventaPesos: cero },
    };
    const r = indiceMixDelPeriodo(data, [0, 1]);
    expect(r.objetivo).toBe(2500);
    expect(r.real).toBeCloseTo(1100 + 900 + 600);
    expect(r.filas[0]).toMatchObject({ clave: 'sillones', plan: 10, afuera: 1 });
    expect(indiceMixDelPeriodo(data, [0]).indice).toBeCloseTo(1);
  });
  it('dif absoluta por categoria', () => {
    expect(difAbsolutaPorCategoria([-5, 3, 0])).toBe(8);
  });
  it('desvío de facturación: cantidad + precio = facturado − objetivo, y detecta ticket arriba con pocas unidades', () => {
    const cat = (neto: number[], unidades: number[]) => ({ neto, unidades, facturado: [], listaImporte: [], listaUnidades: [] });
    const cero = [0];
    // Plan 100 u a $10 = $1.000; se facturaron 80 u a $12,5 = $1.000 + mes cerrado (dt = dm).
    const data = {
      diasTranscurridos: [20],
      diasTotal: [20],
      real: { categoriasAdm: { sillones: cat([1000], [80]), colchones: cat(cero, cero), block: cat(cero, cero), reventa: cat(cero, cero) } },
      objetivo: { planVenta: { sillones: [100], colchones: cero, block: cero, reventa: cero }, sillonesPesos: [1000], colchonesPesos: cero, blockPesos: cero, reventaPesos: cero },
    };
    const d = desvioFacturacion(data, [0]);
    expect(d.real - d.objetivo).toBeCloseTo(d.efectoCantidad + d.efectoPrecio);
    expect(d.efectoCantidad).toBeCloseTo(-200); // 20 u menos × $10
    expect(d.efectoPrecio).toBeCloseTo(200); // 80 u × $2,5 más caras
    expect(d.cantidadVsPlan).toBeCloseTo(0.8);
    expect(d.precioVsObjetivo).toBeCloseTo(1.25);
    // mes en curso: el plan se prorratea a la mitad
    const medio = desvioFacturacion({ ...data, diasTranscurridos: [10] }, [0]);
    expect(medio.filas[0]!.planUnidades).toBeCloseTo(50);
    expect(medio.real - medio.objetivo).toBeCloseTo(medio.efectoCantidad + medio.efectoPrecio);
  });
});
