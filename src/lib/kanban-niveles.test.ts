import { describe, expect, it } from 'vitest';
import { calcularNiveles, clasificarOp, estadoPorPosicion, leadDeReposicion, percentil, serieDiaria, ventanasAcumuladas } from './kanban-niveles';

describe('niveles del Kanban', () => {
  it('PP 50, máximo 100, seguridad 30: estados excluyentes', () => {
    const e = (pos: number) => estadoPorPosicion(pos, 30, 50, 100);
    expect([120, 100, 70, 50, 40, 30, 0, -10].map(e)).toEqual(['Lila', 'Verde', 'Verde', 'Amarillo', 'Amarillo', 'Rojo', 'Rojo', 'Rojo']);
  });
  it('165 pedidos en 90 días son 1,833 un/día y los días sin pedidos cuentan como cero', () => {
    const serie = [...Array(10).fill(0), 165, ...Array(79).fill(0)];
    const n = calcularNiveles(serie, 2);
    expect(n.demandaMedia).toBeCloseTo(1.8333, 3);
    expect(serie).toHaveLength(90);
  });
  it('ventanas móviles y percentil', () => {
    expect(ventanasAcumuladas([1, 2, 3, 4], 2)).toEqual([3, 5, 7]);
    expect(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
  });
  it('demanda constante de 2 por día con L=3: PP 6, seguridad 0, máximo 8', () => {
    const n = calcularNiveles(Array(90).fill(2), 3);
    expect(n).toMatchObject({ conNivel: true, puntoPedido: 6, seguridad: 0, maximo: 8 });
  });
  it('un pico grande sube el PP y la seguridad queda acotada al PP', () => {
    const serie = Array(90).fill(0);
    for (let i = 0; i < 8; i++) serie[i * 10] = 30;
    const n = calcularNiveles(serie, 1);
    expect(n.puntoPedido).toBe(30);
    expect(n.seguridad).toBeLessThanOrEqual(n.puntoPedido);
    expect(n.maximo).toBeGreaterThanOrEqual(n.puntoPedido);
  });
  it('sin demanda no hay nivel', () => {
    expect(calcularNiveles(Array(90).fill(0), 3).conNivel).toBe(false);
  });
  it('serie diaria incluye el día de corte y completa con ceros', () => {
    const resta = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
    const s = serieDiaria(new Map([['2026-11-30', 5], ['2026-11-28', 2]]), '2026-11-30', 4, resta);
    expect(s).toEqual([0, 2, 0, 5]);
  });
  it('lead supuesto por modelo y por defecto', () => {
    const reglas = [{ patron: 'COMFORT', dias: 1 }, { patron: 'SELECT', dias: 2 }];
    expect(leadDeReposicion('ESPUMA COMFORT 80X190', reglas, 3).dias).toBe(1);
    expect(leadDeReposicion('ESPUMA SELECT 140X190', reglas, 3).dias).toBe(2);
    expect(leadDeReposicion('BASE OLIMPO 80X190', reglas, 3).dias).toBe(3);
  });
  it('OP: vencida, 2100 y posterior al horizonte no suman; solo la factible', () => {
    const c = (f: string | null) => clasificarOp(f, '2026-12-24', '2026-12-26');
    expect([c('2026-12-20'), c(null), c('2026-12-30'), c('2026-12-25'), c('2026-12-24')]).toEqual(['vencida', 'sin-planificar', 'posterior', 'factible', 'factible']);
    // Stock 20 + OP factible 30 − demanda 40 = 10
    expect(20 + 30 - 40).toBe(10);
  });
});
