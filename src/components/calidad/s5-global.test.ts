import { describe, expect, it } from 'vitest';
import { global5s, type Objetivos5s, type Seguimiento } from './s5-calc';

const fila = (area: string, linea: '3s' | '4s', pct: number) =>
  ({ area, linea, tipo: 'interior', meses: { '2026-11': { pct, peso: 10 } } }) as unknown as Seguimiento['filas'][number];
const anio = (v: number) => Array<number>(12).fill(v);
const objetivos: Objetivos5s = { '2026': { l3s: anio(60), almacen4s: anio(70), pt4s: anio(80) } };
const seg = (filas: Seguimiento['filas']): Seguimiento => ({ meses: ['2026-11'], filas, promedios: {} });

describe('global5s', () => {
  it('pondera las tres partes por igual, en el % y en el objetivo', () => {
    const g = global5s(seg([fila('A', '3s', 50), fila('B', '3s', 70), fila('Almacén', '4s', 40), fila('Depósito producto terminado', '4s', 56)]), '2026-11', objetivos);
    expect(g.pct).toBe(52);
    expect(g.objetivo).toBe(70);
    expect(g.faltan).toEqual([]);
  });
  it('lo que no se auditó no entra en el % ni en el objetivo', () => {
    const g = global5s(seg([fila('A', '3s', 59)]), '2026-11', objetivos);
    expect(g.pct).toBe(59);
    expect(g.objetivo).toBe(60);
    expect(g.incluidas).toEqual(['Línea 3S']);
  });
});
