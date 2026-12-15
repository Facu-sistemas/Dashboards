import { describe, expect, it } from 'vitest';
import { corteDelMes, cumplimiento, inicioConHistorial, metaDelMes } from './calculos-cartera';

describe('cartera para el tablero central', () => {
  it('corte: fin de mes si ya terminó, hoy si está en curso', () => {
    expect(corteDelMes('2026-11', '2026-12-09')).toBe('2026-11-30');
    expect(corteDelMes('2026-12', '2026-12-09')).toBe('2026-12-09');
    expect(corteDelMes('2028-02', '2028-03-01')).toBe('2028-02-29');
  });
  it('el historial útil arranca a los 180 días de la primera compra', () => {
    expect(inicioConHistorial('2025-05-02', 180)).toBe('2025-10-29');
  });
  it('meta: la del mes en la hoja del año; null si no está cargada', () => {
    const metas = { '2026': [350, null, 350, 350, 350, 350, 350, 350, 350, 355, 355, 355] };
    expect(metaDelMes(metas, '2026-01')).toBe(350);
    expect(metaDelMes(metas, '2026-12')).toBe(355);
    expect(metaDelMes(metas, '2026-02')).toBeNull();
    expect(metaDelMes(metas, '2025-12')).toBeNull();
  });
  it('cumplimiento truncado, sin redondear a 100', () => {
    expect(cumplimiento(325, 355)).toBe(91);
    expect(cumplimiento(354, 355)).toBe(99);
    expect(cumplimiento(355, 355)).toBe(100);
  });
});
