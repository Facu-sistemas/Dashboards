import { describe, expect, it } from 'vitest';
import { desgloseZonas, SIN_REMITOS } from './logistica-zonas';
import type { CargaCosto } from './logistica-costos';

const carga = (o: Partial<CargaCosto>): CargaCosto => ({
  id: 'C', fecha: '2026-11-02', zona: 'A', patente: 'AA111AA', proveedor: 'X', km: 0, tarifa: 0, costoReal: 0, fleteClientes: 0, ajuste: 0, kmIdeal: 0, m3SinRegion: 0, m3: 0, clientes: [], costoIdeal: 0, indice: null, ...o,
});

describe('desgloseZonas (LOG-03)', () => {
  const A = carga({ id: 'A1', zona: 'A', m3: 100, km: 200, costoReal: 200_000, costoIdeal: 220_000, clientes: [{ cliente: 'Cli A', m3: 100, kmIdeal: 0, costoIdeal: 220_000 }] });
  const B = carga({ id: 'B1', zona: 'B', m3: 50, km: 150, costoReal: 150_000, costoIdeal: 120_000, clientes: [{ cliente: 'Cli B', m3: 50, kmIdeal: 0, costoIdeal: 120_000 }] });

  it('prueba de aceptación: ratios por zona y total ponderado', () => {
    const { zonas, total } = desgloseZonas([A, B]);
    const a = zonas.find((z) => z.zona === 'A')!;
    const b = zonas.find((z) => z.zona === 'B')!;
    expect([a.costoRealPorM3, a.kmPorM3]).toEqual([2000, 2]);
    expect([b.costoRealPorM3, b.kmPorM3]).toEqual([3000, 3]);
    expect(total.costoRealPorM3).toBeCloseTo(2333.33, 2);
    expect(total.kmPorM3).toBeCloseTo(2.3333, 3);
  });

  it('diferencia ideal − real: A +20.000, B −30.000, total −10.000', () => {
    const { zonas, total } = desgloseZonas([A, B]);
    expect(zonas.find((z) => z.zona === 'A')!.diferencia).toBe(20_000);
    expect(zonas.find((z) => z.zona === 'B')!.diferencia).toBe(-30_000);
    expect(total.diferencia).toBe(-10_000);
  });

  it('carga compartida: los clientes reparten por m³ y los totales cierran con el origen', () => {
    const compartida = carga({ id: 'S1', zona: 'A', m3: 80, km: 300, costoReal: 90_000, fleteClientes: 4_000, ajuste: 1_000, costoIdeal: 50_000, clientes: [{ cliente: 'X', m3: 60, kmIdeal: 0, costoIdeal: 40_000 }, { cliente: 'Y', m3: 20, kmIdeal: 0, costoIdeal: 10_000 }] });
    const { zonas, total } = desgloseZonas([A, compartida]);
    const z = zonas[0]!;
    const x = z.clientes.find((c) => c.cliente === 'X')!;
    expect(x.km).toBe(225);
    expect(x.costoReal).toBe(67_500);
    const suma = (k: 'km' | 'costoReal' | 'costoIdeal' | 'm3' | 'fleteClientes' | 'ajuste') => z.clientes.reduce((a, c) => a + c[k], 0);
    for (const k of ['km', 'costoReal', 'costoIdeal', 'm3', 'fleteClientes', 'ajuste'] as const) {
      expect(suma(k)).toBeCloseTo(z[k], 6);
      expect(z.cargas.reduce((a, c) => a + c[k], 0)).toBeCloseTo(z[k], 6);
    }
    expect(total.km).toBe(500);
    expect(total.costoReal).toBe(290_000);
  });

  it('carga sin remitos va entera a una fila aparte y los cocientes con m³ 0 no se calculan', () => {
    const { zonas } = desgloseZonas([carga({ id: 'V1', zona: 'Z', km: 100, costoReal: 50_000 })]);
    expect(zonas[0]!.clientes).toHaveLength(1);
    expect(zonas[0]!.clientes[0]!.cliente).toBe(SIN_REMITOS);
    expect(zonas[0]!.clientes[0]!.costoReal).toBe(50_000);
    expect(zonas[0]!.costoRealPorM3).toBeNull();
    expect(zonas[0]!.kmPorM3).toBeNull();
  });

  it('el índice de la zona usa la metodología vigente (ideal + ajuste) ÷ (real + flete)', () => {
    const { total } = desgloseZonas([carga({ m3: 10, costoReal: 100, fleteClientes: 20, costoIdeal: 90, ajuste: 18 })]);
    expect(total.indice).toBeCloseTo(90, 6);
  });
});
