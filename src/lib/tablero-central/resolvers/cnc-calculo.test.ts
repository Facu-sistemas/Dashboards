import { describe, expect, it } from 'vitest';
import { cncDelMes, perdida } from './cnc-calculo';

const P = [
  { motivo: 'Calidad', nota: 'GARANTIA REAL', cuenta: true, flete: true, horas: 2, pct: 1, monto: 0, dueno: 'Producción', desc: '' },
  { motivo: 'Comercial', nota: 'N/C POR DESCUENTO', cuenta: false, flete: false, horas: 0, pct: 0, monto: 0, dueno: 'Comercial', desc: '' },
];
const nota = (id: number, n: string, importe: number, fletePct: number | null = 5) => ({ id, fecha: '', nc: '', cliente: '', motivo: '', nota: n, importe, fletePct });

describe('CNC (misma cuenta que Planta > Calidad CNC)', () => {
  it('pérdida = % importe + flete + horas × valor hora − recupero, con piso 0', () => {
    expect(perdida(1000, 0, { cuenta: true, flete: true, horas: 2, pct: 1 }, 0.05, 100)).toBe(1000 + 50 + 200);
    expect(perdida(1000, 5000, { cuenta: true, flete: false, horas: 0, pct: 1 }, 0.05, 100)).toBe(0);
  });
  it('suma solo las notas que cuentan y superan el mínimo; cruza la nota sin tildes', () => {
    const r = cncDelMes({ valorHora: 100, notas: [nota(1, 'Garantía real', 10000), nota(2, 'N/C por descuento', 5000), nota(3, 'Garantía real', 500)] }, {}, P, 1000);
    expect(r.cuentan).toBe(1);
    expect(r.total).toBe(10000 + 500 + 200);
  });
  it('los parámetros guardados pisan a los del archivo', () => {
    const r = cncDelMes({ valorHora: 100, notas: [nota(1, 'Garantía real', 10000)] }, { 'GARANTIA REAL': { cuenta: false, flete: false, horas: 0, pct: 0 } }, P, 1000);
    expect(r.cuentan).toBe(0);
  });
});
