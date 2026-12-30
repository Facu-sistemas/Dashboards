import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sumasVacias } from '@/lib/estado-resultados-calc';

const mocks = vi.hoisted(() => ({ leerCierreEr: vi.fn(), getFacturacionTest: vi.fn(), readGroup: vi.fn() }));
vi.mock('@/lib/supabase/er-cierres', () => ({ leerCierreEr: mocks.leerCierreEr }));
vi.mock('@/lib/odoo/rentabilidad/facturacion-test', () => ({ getFacturacionTest: mocks.getFacturacionTest }));
vi.mock('@/lib/odoo/client', () => ({ readGroup: mocks.readGroup }));
vi.mock('@/lib/cache', () => ({ withTtlCache: (_k: string, _t: number, f: () => unknown) => f() }));

import { getEstadoResultados } from './estado-resultados';

const total = (d: Awaited<ReturnType<typeof getEstadoResultados>>, clave: string) => d.lineas.find((l) => l.clave === clave)!.valores.total;

describe('cierre mensual del Estado de resultados', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readGroup.mockResolvedValue([]);
    mocks.getFacturacionTest.mockResolvedValue({ filas: [] });
  });

  it('un mes cerrado sale de la foto y no consulta Odoo', async () => {
    const sumas = sumasVacias();
    sumas.ventas.colchones = 1000;
    sumas.mp.colchones = 400;
    const datos = { periodo: '2025-03', sumas, ventas: [], costos: [], pctFacturacion: {}, pctM3: {}, pctDesperdicio: 2, avisos: [] };
    mocks.leerCierreEr.mockResolvedValue({ datos, cierre: { por: 'facu', en: '2025-04-05T12:00:00Z' } });
    const d = await getEstadoResultados(2025, 'M2');
    expect(total(d, 'ventas')).toBe(1000);
    expect(total(d, 'mp')).toBe(-400);
    expect(d.cierres).toEqual({ '2025-03': { por: 'facu', en: '2025-04-05T12:00:00Z' } });
    expect(mocks.getFacturacionTest).not.toHaveBeenCalled();
    expect(mocks.readGroup).not.toHaveBeenCalled();
  });

  it('un mes abierto se calcula en vivo', async () => {
    mocks.leerCierreEr.mockResolvedValue(null);
    const d = await getEstadoResultados(2025, 'M2');
    expect(d.cierres).toEqual({ '2025-03': null });
    expect(mocks.getFacturacionTest).toHaveBeenCalledOnce();
  });

  it('si no se puede leer el cierre falla, en vez de mostrar números en vivo', async () => {
    mocks.leerCierreEr.mockRejectedValue(new Error('sin red'));
    await expect(getEstadoResultados(2025, 'M2')).rejects.toThrow('sin red');
  });
});
