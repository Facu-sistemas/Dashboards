import { describe, expect, it } from 'vitest';
import { paretoBanco } from './resumen-utils';

const r = (nombre: string, bancoHorasSaldo: number) => ({ nombre, bancoHorasSaldo });

describe('Pareto de banco de horas', () => {
  it('ordena de mayor a menor, ignora saldos en cero o en contra y marca a quienes juntan el 80 %', () => {
    const p = paretoBanco([r('C', 20), r('A', 50), r('D', 0), r('E', -30), r('B', 30)]);
    expect(p.filas.map((f) => f.row.nombre)).toEqual(['A', 'B', 'C']);
    expect(p.total).toBe(100);
    expect(p.filas.map((f) => f.acumulado)).toEqual([0.5, 0.8, 1]);
    expect(p.filas.map((f) => f.dentro)).toEqual([true, true, false]);
    expect(p.dentro).toBe(2);
  });
  it('quien cruza el corte queda adentro', () => {
    expect(paretoBanco([r('A', 79), r('B', 11), r('C', 10)]).dentro).toBe(2);
  });
  it('sin nadie a favor', () => {
    expect(paretoBanco([r('A', -1)])).toEqual({ filas: [], total: 0, dentro: 0 });
  });
});
