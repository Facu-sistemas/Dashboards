import { describe, expect, it } from 'vitest';
import { estadisticas } from './demora-logistica';
import { claveGranularidad, filtrar, FILTROS_VACIOS, lunesDe, resumirRegistros, type ProductoVista, type RegistroVista } from './demora-logistica-vista';

const productos = new Map<number, ProductoVista>([
  [1, { id: 1, nombre: 'Colchón K', categoria: 'Colchones', familia: 'colchones', kanban: true }],
  [2, { id: 2, nombre: 'Sillón NK', categoria: 'Sillones', familia: 'sillones', kanban: false }],
]);
const reg = (p: number, z: number, h: Record<number, number>, nc: RegistroVista['nc'] = {}): RegistroVista => ({ f: '2026-11-03', p, z, d: Object.values(h).reduce((a, b) => a + b, 0) + Object.values(nc).reduce((a, b) => a + (b ?? 0), 0), h, nc });

describe('LOG 05 · vista', () => {
  const regs = [reg(1, 10, { 2: 9000 }), reg(2, 20, { 8: 1000 }, { 'sin-pedido': 100 })];

  it('el total sale de unidad-días, no de promediar los promedios de cada grupo', () => {
    const e = estadisticas(resumirRegistros(regs).grupo);
    expect(e.promedio).toBeCloseTo((9000 * 2 + 1000 * 8) / 10000, 10);
    expect(e.cobertura).toBeCloseTo((10000 / 10100) * 100, 10);
  });

  it('los filtros operan sobre lo ya asignado: política, familia, zona y producto', () => {
    expect(filtrar(regs, productos, { ...FILTROS_VACIOS, politica: 'kanban' })).toHaveLength(1);
    expect(filtrar(regs, productos, { ...FILTROS_VACIOS, familia: 'sillones' })[0]!.p).toBe(2);
    expect(filtrar(regs, productos, { ...FILTROS_VACIOS, zona: 20 })).toHaveLength(1);
    expect(filtrar(regs, productos, { ...FILTROS_VACIOS, producto: 1 })[0]!.z).toBe(10);
    expect(filtrar(regs, productos, FILTROS_VACIOS)).toHaveLength(2);
  });

  it('si el filtro deja afuera todo, no hay datos calculables (no cero)', () => {
    const e = estadisticas(resumirRegistros(filtrar(regs, productos, { ...FILTROS_VACIOS, producto: 99 })).grupo);
    expect(e.promedio).toBeNull();
  });

  it('semanas de lunes a domingo y meses calendario', () => {
    expect(lunesDe('2026-11-01')).toBe('2026-10-26'); // domingo
    expect(lunesDe('2026-11-02')).toBe('2026-11-02'); // lunes
    expect(claveGranularidad('2026-11-08', 'semana')).toBe('2026-11-02');
    expect(claveGranularidad('2026-11-08', 'mes')).toBe('2026-11');
    expect(claveGranularidad('2026-11-08', 'dia')).toBe('2026-11-08');
  });
});
