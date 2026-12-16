import { describe, expect, it } from 'vitest';
import { eqDelPeriodo, eqMensual, ticketsObjetivo, totalEqMensual } from './equivalente-por-monto';

const doce = (v: number) => Array(12).fill(v) as number[];

describe('ticketsObjetivo', () => {
  it('es consensuado $ ÷ unidades del plan, mes a mes', () => {
    const pesos = doce(0);
    const plan = doce(0);
    pesos[0] = 1000;
    plan[0] = 10;
    pesos[1] = 3000;
    plan[1] = 20;
    const t = ticketsObjetivo(pesos, plan);
    expect(t[0]).toBe(100);
    expect(t[1]).toBe(150);
  });

  it('un mes sin plan usa el ticket del año', () => {
    const pesos = doce(0);
    const plan = doce(0);
    pesos[0] = 1000;
    plan[0] = 10;
    pesos[1] = 3000;
    plan[1] = 20; // año: 4000 ÷ 30
    const t = ticketsObjetivo(pesos, plan);
    expect(t[5]).toBeCloseTo(4000 / 30);
  });

  it('sin ningún plan queda en 0', () => {
    expect(ticketsObjetivo(doce(0), doce(0))).toEqual(doce(0));
  });
});

describe('total equivalente por monto', () => {
  it('suma monto ÷ ticket de sillón de las cuatro categorías, reventa incluida', () => {
    const ticket = doce(100);
    const montos = {
      sillones: doce(1000), // 10
      colchones: doce(500), // 5
      block: doce(200), // 2
      reventa: doce(300), // 3
    };
    expect(totalEqMensual(montos, ticket)[0]).toBe(20);
  });

  it('los sillones, divididos por su propio ticket, dan sus unidades', () => {
    expect(eqMensual(doce(1500), doce(150))[3]).toBe(10);
  });

  it('un mes sin ticket no aporta', () => {
    const t = doce(100);
    t[2] = 0;
    expect(eqMensual(doce(1000), t)[2]).toBe(0);
  });

  it('eqDelPeriodo suma solo los meses elegidos', () => {
    expect(eqDelPeriodo(doce(1000), doce(100), [0, 1, 2])).toBe(30);
  });
});

import { filasIngresoTicket } from './equivalente-por-monto';

describe('filasIngresoTicket', () => {
  const datos = () => ({
    unidades: { sillones: doce(10), colchones: doce(30), block: doce(550), reventa: doce(0) },
    ingreso: { sillones: doce(1000), colchones: doce(1500), block: doce(550), reventa: doce(200) },
    ticketObjetivo: { sillones: doce(100), colchones: doce(40), block: doce(1), reventa: doce(0) },
  });

  it('arma ingreso, ticket real, ticket objetivo y equivalente por categoría', () => {
    const f = filasIngresoTicket(datos(), [0]);
    const col = f.find((x) => x.clave === 'colchones')!;
    expect(col.ingreso).toBe(1500);
    expect(col.ticketReal).toBe(50);
    expect(col.ticketObjetivo).toBe(40);
    expect(col.eq).toBe(15);
    expect(f.find((x) => x.clave === 'reventa')!.eq).toBe(2);
  });

  it('una categoría sin unidades queda sin ticket', () => {
    const r = filasIngresoTicket(datos(), [0]).find((x) => x.clave === 'reventa')!;
    expect(r.ticketReal).toBeNull();
    expect(r.ticketObjetivo).toBeNull();
  });

  it('varios meses: suma ingresos y unidades', () => {
    const s = filasIngresoTicket(datos(), [0, 1, 2]).find((x) => x.clave === 'sillones')!;
    expect(s.unidades).toBe(30);
    expect(s.ingreso).toBe(3000);
    expect(s.ticketReal).toBe(100);
  });
});
