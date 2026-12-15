import { describe, expect, it } from 'vitest';
import { CONTROLES_DEFAULT, compraPuntual, computeSnapshot, grupoAPorMes, groupByClient, mesesDelPeriodo, movimientosDelAnio, type CarteraRecord } from './cartera-clientes-calc';

const M = 1_000_000;
const compra = (ci: number, fecha: string, monto = 2 * M) => [ci, fecha, monto, 0, 0, 0] as unknown as CarteraRecord;
const ctrl = { ...CONTROLES_DEFAULT, cutoffStr: '2026-06-15' };
const mensual = (ci: number, meses: string[], monto: number) => meses.map((m) => compra(ci, `${m}-10`, monto));

// 0: compra siempre y pesa mucho. 1: activo en 2025, vuelve en marzo. 2: primera compra en abril.
// 3: una sola compra enorme, dentro del 80% junto con el 0. 4: compra por debajo del mínimo.
const records = [
  ...mensual(0, ['2025-01', '2025-05', '2025-08', '2025-11', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'], 50 * M),
  compra(1, '2025-06-10'),
  compra(1, '2026-03-10'),
  compra(2, '2026-04-10', 200 * M),
  compra(3, '2026-05-05', 300 * M),
  compra(4, '2026-05-05', 100_000),
];
const byClient = groupByClient(records);
const movs = movimientosDelAnio(byClient, '2025-01-10', ctrl, 2026);
const mes = (n: number) => movs.find((m) => m.mes === n)!;

describe('movimientos de clientes activos', () => {
  it('el cierre de cada mes es inicio + altas + reactivados − los que dejan de ser activos', () => {
    expect(movs.map((m) => m.mes)).toEqual([0, 1, 2, 3, 4, 5]);
    movs.forEach((m, i) => {
      expect(m.inicio + m.ids.altas.length + m.ids.react.length - m.ids.bdorm.length).toBe(m.cierre);
      if (i > 0) expect(m.inicio).toBe(movs[i - 1]!.cierre);
    });
  });

  it('separa la primera vez que es activo (alta) de la vuelta (reactivado)', () => {
    expect(mes(2).ids.react).toEqual([1]);
    expect(mes(2).ids.altas).toEqual([]);
    expect(mes(3).ids.altas).toEqual([2]);
  });

  it('no cuenta como activo al que compra menos del monto mínimo', () => {
    expect(movs.some((m) => m.ids.altas.includes(4))).toBe(false);
  });
});

describe('grupo A', () => {
  it('el que pesa mucho pero compró pocos meses es compra puntual, no cliente A', () => {
    const snap = computeSnapshot(byClient, '2025-01-10', ctrl.cutoffStr, 90, M, 180, '12');
    const punt = compraPuntual(snap, byClient, ctrl.cutoffStr);
    expect(punt.has(3)).toBe(true);
    expect(punt.has(0)).toBe(false);
  });

  it('cierre = inicio + entran − salen, y cada A está en un solo estado', () => {
    for (const g of grupoAPorMes(movs, byClient, ctrl)) {
      const { entran, dejaron, menos, comprando, dormidos, perdidos } = g.filas;
      expect(g.inicio + entran.length - dejaron.length - menos.length).toBe(g.cierre);
      expect(comprando.length + dormidos.length + perdidos.length).toBe(g.cierre);
    }
  });
});

it('mesesDelPeriodo: mes, trimestre y acumulado', () => {
  expect(mesesDelPeriodo('mes', 4)).toEqual([4]);
  expect(mesesDelPeriodo('q3', 4)).toEqual([6, 7, 8]);
  expect(mesesDelPeriodo('acum', 2)).toEqual([0, 1, 2]);
});
