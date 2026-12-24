import { describe, expect, it } from 'vitest';
import { participacionKanban } from './kanban-participacion';

describe('participación Kanban', () => {
  it('886 Kanban y 1.037 No Kanban dan 46,1 %', () => {
    const r = participacionKanban([
      { familia: 'colchones', kanban: true, stock: 886 },
      { familia: 'colchones', kanban: false, stock: 1037 },
    ]);
    expect(r.total).toBe(1923);
    expect(r.pct).toBeCloseTo(46.07, 1);
    expect(r.pctNoKanban).toBeCloseTo(53.93, 1);
  });
  it('ignora sillones, reventa y stock no positivo', () => {
    const r = participacionKanban([
      { familia: 'colchones', kanban: true, stock: 10 },
      { familia: 'sillones', kanban: false, stock: 500 },
      { familia: 'reventa', kanban: false, stock: 500 },
      { familia: 'colchones', kanban: false, stock: -5 },
    ]);
    expect(r).toMatchObject({ kanban: 10, noKanban: 0, total: 10, pct: 100 });
  });
  it('sin stock del universo no hay dato', () => {
    expect(participacionKanban([]).pct).toBeNull();
  });
});
