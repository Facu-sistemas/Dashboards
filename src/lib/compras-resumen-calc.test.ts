import { describe, expect, it } from 'vitest';
import { cruzarMes, lineasDelLibro, lineasDelPlan, type LineaPresupuesto, type Recepcion } from './compras-resumen-calc';

const linea = (x: Partial<LineaPresupuesto>): LineaPresupuesto => ({ id: 1, nombre: 'A', categoria: 'Madera', reventa: false, nuevo: 100, pedido: 0, precio: 10, ...x });
const rec = (x: Partial<Recepcion>): Recepcion => ({ id: 1, nombre: 'A', categoria: 'Madera', reventa: false, mes: '2026-12', u: 5, costo: 99, ...x });

describe('cruzarMes', () => {
  it('valoriza lo recibido al precio del presupuesto y, sin presupuesto, al costo', () => {
    const r = cruzarMes({ origen: 'foto', lineas: [linea({ pedido: 100 })] }, [rec({}), rec({ id: 2, nombre: 'B', categoria: 'Telas', u: 2, costo: 30 })]);
    expect(r.totales).toMatchObject({ presupuesto: 200, nuevo: 100, pedido: 100, real: 110, pct: expect.closeTo(55), fueraDeAlcance: 0 });
    expect(r.categorias.map((c) => [c.nombre, c.presupuesto, c.real])).toEqual([['Madera', 200, 50], ['Telas', 0, 60]]);
  });
  it('con el libro (solo materia prima) la reventa queda afuera; con la foto cuenta', () => {
    const reventa = rec({ id: 9, reventa: true, u: 1, costo: 40 });
    expect(cruzarMes({ origen: 'libro', lineas: [linea({})] }, [reventa]).totales).toMatchObject({ real: 0, fueraDeAlcance: 40 });
    expect(cruzarMes({ origen: 'foto', lineas: [linea({})] }, [reventa]).totales).toMatchObject({ real: 40, fueraDeAlcance: 0 });
  });
  it('sin presupuesto no hay porcentaje', () => {
    expect(cruzarMes({ origen: 'ninguno', lineas: [] }, [rec({})]).totales.pct).toBeNull();
  });
});

describe('presupuesto del mes', () => {
  const libro = {
    meta: { aprob: [{ clave: 202611, mes: 'nov' }, { clave: 202612, mes: 'dic' }] },
    cols: ['SKU', 'Categoría', 'Costo presup', 'Aprob $ 1', 'Aprob $ 2', 'Entr aprob $ 1', 'Entr aprob $ 2'],
    rows: [['X', 'Otros', 7, 1, 200, 2, 50], ['Y', 'Otros', 7, 5, 0, 0, 0]],
    cerrados: [{ clave: 202610, mes: 'oct', rows: [['X', 'Otros', 'A', 'Local', 7, 0, 0, 0, 300, 120]] }],
  };
  it('lee el libro: mes abierto, mes cerrado y mes que no está', () => {
    expect(lineasDelLibro(libro, '2026-12', () => ({ id: 3, categoria: 'Madera' }))).toEqual([{ id: 3, nombre: 'X', categoria: 'Madera', reventa: false, nuevo: 200, pedido: 50, precio: 7 }]);
    expect(lineasDelLibro(libro, '2026-10', () => undefined)).toMatchObject([{ id: null, categoria: 'Otros', nuevo: 300 }]);
    expect(lineasDelLibro(libro, '2027-05', () => undefined)).toBeNull();
  });
  it('lee el plan: compra del mes + OC que llegan', () => {
    const f = { productId: 1, nombre: 'A', categoria: 'Madera', tipo: 'Reventa', costo: 9, precioPrincipal: { precioArs: 10 }, compraPesos: [0, 70], ocLlegan: [1, 3, 0, 0] };
    const plan = { meses: [{ mes: '2026-12' }, { mes: '2027-01' }], filas: [f] } as never;
    expect(lineasDelPlan(plan, '2027-01')).toEqual([{ id: 1, nombre: 'A', categoria: 'Madera', reventa: true, nuevo: 70, pedido: 30, precio: 10 }]);
    expect(lineasDelPlan(plan, '2030-01')).toBeNull();
  });
});
