import { describe, expect, it, vi } from 'vitest';
import { estadoRentabilidad, objetivoRentabilidad } from '@/lib/rentabilidad-objetivos';

const fila = (n: number, nombre: string, valores: string[]) => Object.fromEntries([[`A${n}`, { content: nombre }], ...valores.map((v, i) => [`${String.fromCharCode(67 + i)}${n}`, { content: v }])]);
vi.mock('./spreadsheet-snapshot', () => ({
  fetchDashboardSnapshotOrLatestShare: async () => ({
    sheets: [
      {
        name: '2026',
        cells: {
          ...fila(10, 'Mensual', ['99%']), // de otro bloque: no entra
          A59: { content: 'RENTABILIDAD' },
          ...fila(60, 'Mensual', ['12.7%', '11.6%', '11.5%', '19.1%', '19.1%', '10%', '21.3%', '19.7%', '17.2%', '19.4%', '17.6%', '-2.7', '15%']),
          ...fila(61, 'Acumulada', ['0.127', '0.122', '0.11900000000000001', '0.14', '0.152', '0.141', '0.153', '0.16', '0.162', '0.165', '0.162', '0.15']),
          ...fila(62, 'Trimestral', ['0.11900000000000001', '12.2%', '11.9%', '0.157', '15.2%', '14.1%', '0.19399999999999998', '16%', '16.2%', '0.11699999999999999', '16.2%', '15%']),
        },
      },
      { name: '2027', cells: { A59: { content: 'RENTABILIDAD' }, ...fila(60, 'Mensual', ['10,2%', '=C60*2']) } },
      { name: '2028', cells: {} },
    ],
  }),
}));
const { getObjetivosRentabilidad, getObjetivosRentabilidadSeguro } = await import('./objetivos-rentabilidad');

describe('objetivos de rentabilidad desde Odoo', () => {
  it('lee mensual, acumulada y trimestral de la hoja del año', async () => {
    const o = (await getObjetivosRentabilidad())['2026']!;
    expect(o.mensual).toEqual([12.7, 11.6, 11.5, 19.1, 19.1, 10, 21.3, 19.7, 17.2, 19.4, 17.6, -2.7]);
    expect(o.acumulada).toEqual([12.7, 12.2, 11.9, 14, 15.2, 14.1, 15.3, 16, 16.2, 16.5, 16.2, 15]);
    // Celdas combinadas: no toma los restos que quedaron debajo.
    expect(o.trimestral).toEqual([11.9, 15.7, 19.4, 11.7]);
  });
  it('entiende coma, fórmulas y meses vacíos; un año sin cargar queda en null', async () => {
    const o = (await getObjetivosRentabilidadSeguro(2027))!;
    expect(o.mensual.slice(0, 3)).toEqual([10.2, 20.4, null]);
    expect(await getObjetivosRentabilidadSeguro(2028)).toBeNull();
  });
  it('cada período usa su fila y sin dato cae al 10% fijo', async () => {
    const o = await getObjetivosRentabilidadSeguro(2026);
    expect(objetivoRentabilidad(o, 'M10')).toEqual({ valor: 17.6, deOdoo: true });
    expect(objetivoRentabilidad(o, 'Q4')).toEqual({ valor: 11.7, deOdoo: true });
    expect(objetivoRentabilidad(o, 'ACU', 10)).toEqual({ valor: 16.2, deOdoo: true });
    expect(objetivoRentabilidad(o, 'ACU', -1)).toEqual({ valor: 10, deOdoo: false });
    expect(objetivoRentabilidad(null, 'M0')).toEqual({ valor: 10, deOdoo: false });
  });
  it('semáforo: amarillo hasta la mitad del objetivo, también con objetivo negativo', () => {
    expect(['16.2', '13.8', '8.1', '8'].map((v) => estadoRentabilidad(Number(v), 16.2))).toEqual(['verde', 'amarillo', 'amarillo', 'rojo']);
    expect([-2, -3, -5].map((v) => estadoRentabilidad(v, -2.7))).toEqual(['verde', 'amarillo', 'rojo']);
    expect(estadoRentabilidad(null, 10)).toBeNull();
  });
});
