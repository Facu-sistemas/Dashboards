import { describe, expect, it } from 'vitest';
import { corteDelMes, inicioConHistorial, metaClientesActivos } from './calculos-cartera';

describe('cartera para el tablero central', () => {
  it('corte: fin de mes si ya terminó, hoy si está en curso', () => {
    expect(corteDelMes('2026-11', '2026-12-09')).toBe('2026-11-30');
    expect(corteDelMes('2026-12', '2026-12-09')).toBe('2026-12-09');
    expect(corteDelMes('2028-02', '2028-03-01')).toBe('2028-02-29');
  });
  it('el historial útil arranca a los 180 días de la primera compra', () => {
    expect(inicioConHistorial('2025-05-02', 180)).toBe('2025-10-29');
  });
  it('meta = promedio de cierres anteriores +10%', () => {
    expect(metaClientesActivos([])).toBeNull();
    expect(metaClientesActivos([300, 340, 320])).toEqual({ baseline: 320, meta: 352 });
  });
});
