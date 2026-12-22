import { describe, expect, it, vi } from 'vitest';

vi.mock('./spreadsheet-snapshot', () => ({
  fetchDashboardSnapshotOrLatestShare: async () => ({
    sheets: [
      { name: '2027', cells: { A49: { content: 'OBJETIVO DE PRODUCTIVIDAD' }, A50: { content: 'Total' }, C50: { content: '0.85' }, A51: { content: 'Sillones' }, C51: { content: '0.8' }, F51: { content: '0.9' }, A52: { content: 'Colchones' } } },
      { name: '2026', cells: {} },
    ],
  }),
}));
const { getObjetivosProductividad, getObjetivoProductividadSeguro } = await import('./objetivos-productividad');

describe('objetivo de productividad desde Odoo', () => {
  it('un mes vacío hereda el último cargado', async () => {
    const o = await getObjetivosProductividad();
    expect(o['2027']!.total).toEqual(Array(12).fill(85));
    expect(o['2027']!.sillones!.slice(0, 7)).toEqual([80, 80, 80, 90, 90, 90, 90]);
    expect(o['2027']!.colchones).toEqual(Array(12).fill(null));
    expect(o['2026']).toBeUndefined();
  });
  it('sin objetivo del año devuelve null (usa el fijo del catálogo)', async () => {
    expect(await getObjetivoProductividadSeguro('2026-12')).toBeNull();
    expect(await getObjetivoProductividadSeguro('2027-03')).toBe(85);
  });
});
