import { describe, expect, it } from 'vitest';
import { analizarDemora, origenDeOrden, percentilPonderado, UMBRAL_SIN_CIERRE_DIAS } from './demora-analisis';

describe('origenDeOrden', () => {
  it('pedido si cita un pedido de venta', () => {
    expect(origenDeOrden('S16550')).toBe('pedido');
    expect(origenDeOrden('OP/14094, S18064')).toBe('pedido');
    expect(origenDeOrden('S18064,WH/MO/211570')).toBe('pedido');
  });
  it('stock si es reposición, sin origen o de otra orden', () => {
    expect(origenDeOrden('OP/14094')).toBe('stock');
    expect(origenDeOrden('WH/MO/211570')).toBe('stock');
    expect(origenDeOrden(false)).toBe('stock');
    expect(origenDeOrden('')).toBe('stock');
    expect(origenDeOrden('Reporte de scrap')).toBe('stock');
  });
});

describe('percentilPonderado', () => {
  it('pondera por unidades', () => {
    const l = [{ dias: 1, cant: 90 }, { dias: 100, cant: 10 }];
    expect(percentilPonderado(l, 0.5)).toBe(1);
    expect(percentilPonderado(l, 0.9)).toBe(1);
    expect(percentilPonderado(l, 0.95)).toBe(100);
  });
  it('vacío = null', () => expect(percentilPonderado([], 0.5)).toBeNull());
});

describe('analizarDemora', () => {
  const lineas = [
    { dias: 2, cant: 10, origen: 'pedido' as const },
    { dias: 4, cant: 10, origen: 'pedido' as const },
    { dias: 200, cant: 20, origen: 'stock' as const },
  ];
  it('separa pedido de stock y no cambia el promedio total', () => {
    const a = analizarDemora(lineas);
    expect(a.todas.promedio).toBeCloseTo((20 + 40 + 4000) / 40);
    expect(a.pedido.promedio).toBe(3);
    expect(a.stock.promedio).toBe(200);
    expect(a.pedido.unidadesVinculadas + a.stock.unidadesVinculadas).toBe(a.todas.unidadesVinculadas);
  });
  it('marca sin cierre y calcula el promedio sin ellas', () => {
    const a = analizarDemora(lineas);
    expect(UMBRAL_SIN_CIERRE_DIAS).toBe(60);
    expect(a.sinCierreUnidades).toBe(20);
    expect(a.sinCierrePct).toBe(50);
    expect(a.sinCierre.promedio).toBe(3);
    expect(a.pedidoSinCierre.unidadesVinculadas).toBe(20);
  });
  it('dispersión', () => {
    const a = analizarDemora(lineas);
    expect(a.p10).toBe(2);
    expect(a.p90).toBe(200);
    expect(a.todas.desvio).toBeGreaterThan(90);
  });
  it('sin datos', () => {
    const a = analizarDemora([]);
    expect(a.todas.promedio).toBeNull();
    expect(a.p10).toBeNull();
    expect(a.sinCierrePct).toBeNull();
  });
});
