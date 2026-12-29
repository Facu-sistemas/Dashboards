import { describe, expect, it } from 'vitest';
import { compararPlanes, costoTransporte, economia, faltantes, m3De, planificar, proyeccionPorZona, separarPorDisponibilidad, type DatosPlan, type ItemCamion, type LineaPlan, type ParametrosPlan } from './planificador-cargas';

const dias = ['2026-12-29', '2026-12-30', '2026-12-31'];
const linea = (id: number, pendiente: number, extra: Partial<LineaPlan> = {}): LineaPlan => ({ id, pedido: `S${id}`, remitos: [], clienteId: id, cliente: `C${id}`, ciudad: '', zona: 'Z', region: 'Z - 5%', kmBanda: 400, productoId: 1, producto: 'X', categoria: 'Colchones', fecha: `2026-12-0${id} 10:00:00`, pactada: null, pendiente, vol: 1, precio: 100, recargo: 5, prefacturado: 0, ...extra });
const datos = (lineas: LineaPlan[], stock: Record<number, number>, ops: DatosPlan['ops'] = []): DatosPlan => ({ hoy: dias[0]!, dias, lineas, stock, ops, tarifaIdeal: 1764 });
const op = (cantidad: number, fecha: string | null, productoId = 1) => ({ nombre: `MO-${cantidad}-${fecha}`, productoId, producto: 'X', cantidad, fecha, componentes: true });
const par = (x: Partial<ParametrosPlan> = {}): ParametrosPlan => ({ escenario: 'fifo', objetivo: 1, maximo: 96, cupos: [4, 4, 4], usarOp: true, ...x });
const cant = (p: ReturnType<typeof planificar>, dia: string) => p.camiones.filter((c) => c.dia === dia).flatMap((c) => c.items.map((i) => [i.linea.id, i.cantidad]));

describe('planificador de cargas', () => {
  it('reparte 30 en stock entre 10, 15 y 20 y completa con la OP de mañana, sin duplicar', () => {
    const p = planificar(datos([linea(3, 20), linea(1, 10), linea(2, 15)], { 1: 30 }, [op(15, dias[1]!)]), par());
    expect(cant(p, dias[0]!)).toEqual([[1, 10], [2, 15], [3, 5]]);
    expect(cant(p, dias[1]!)).toEqual([[3, 15]]);
    expect(cant(p, dias[2]!)).toEqual([]);
  });
  it('no cuenta OP vencidas ni sin planificar, y las de hoy recién cuentan desde mañana', () => {
    const d = datos([linea(1, 40)], {}, [op(10, '2026-12-20'), op(10, null), op(7, dias[0]!)]);
    expect(proyeccionPorZona(d)[0]!.acumulado).toEqual([0, 7, 7]);
    expect(faltantes(d)[0]).toMatchObject({ unidades: 33, riesgo: 'vencida' });
  });
  it('sin OP futuras solo usa lo físico', () => {
    const p = planificar(datos([linea(1, 40)], { 1: 5 }, [op(20, dias[1]!)]), par({ usarOp: false }));
    expect(m3De(p.camiones.flatMap((c) => c.items))).toBe(5);
  });
  it('nunca pasa el máximo, no propone por debajo del objetivo y respeta el cupo diario', () => {
    const d = datos([linea(1, 500)], { 1: 500 });
    const p = planificar(d, par({ objetivo: 90, maximo: 96, cupos: [1, 2, 0] }));
    expect(p.camiones.map((c) => c.m3)).toEqual([96, 96, 96]);
    expect(planificar(datos([linea(1, 89)], { 1: 89 }), par({ objetivo: 90 })).camiones).toEqual([]);
  });
  it('el consolidado llena un camión que el FIFO reparte entre zonas, y la comparación muestra a quién posterga', () => {
    const d = datos([linea(1, 50, { zona: 'A' }), linea(2, 100, { zona: 'B' })], { 1: 100 });
    const o = { objetivo: 90, cupos: [1, 1, 1] };
    const f = planificar(d, par(o));
    const c = planificar(d, par({ ...o, escenario: 'consolidado' }));
    expect(f.camiones).toHaveLength(0);
    expect(c.camiones.map((x) => [x.zona, x.m3])).toEqual([['B', 96]]);
    expect(compararPlanes(d, f, c).map((x) => [x.linea.id, x.efecto, x.unidades])).toEqual([[2, 'adelanta', 96]]);
  });
  it('la zona priorizada va primero', () => {
    const d = datos([linea(1, 95, { zona: 'A' }), linea(2, 91, { zona: 'B' })], { 1: 200 });
    expect(planificar(d, par({ objetivo: 90, escenario: 'consolidado', prioridad: 'B' })).camiones[0]!.zona).toBe('B');
  });

  const items: ItemCamion[] = [
    { linea: linea(1, 10, { precio: 100_000, recargo: 5_000 }), cantidad: 10, yaFacturadas: 0, partes: [{ op: null, fecha: null, cantidad: 10 }] },
    { linea: linea(2, 5, { precio: 200_000, recargo: 10_000 }), cantidad: 5, yaFacturadas: 0, partes: [{ op: 'MO', fecha: dias[1]!, cantidad: 5 }] },
  ];
  it('ejemplo económico del informe', () => {
    const e = { ...economia(items, 1764), costoIdeal: 300_000 };
    expect([e.mercaderia, e.recargo, e.total]).toEqual([2_000_000, 100_000, 2_100_000]);
    const t = costoTransporte(e, 100, 3_200)!;
    expect([t.real, t.diferencia, t.absorbido, t.pctAbsorbido, t.pctFlete, t.indice]).toEqual([320_000, -20_000, 220_000, 11, 16, 93.75]);
    const con = economia([{ ...items[0]!, yaFacturadas: 5 }, items[1]!], 1764);
    expect(con.total).toBe(1_575_000);
    expect(con.valorDespacho).toBe(2_000_000);
    expect(costoTransporte(e, null, 3_200)).toBeNull();
  });
  it('lo ya facturado se descuenta una sola vez entre camiones, y listo + condicionado = camión', () => {
    const p = planificar(datos([linea(1, 150, { prefacturado: 100 })], { 1: 150 }), par({ objetivo: 50 }));
    expect(p.camiones.flatMap((c) => c.items.map((i) => i.yaFacturadas))).toEqual([96, 4]);
    const s = separarPorDisponibilidad(items);
    expect(economia(s.listo, 1).total + economia(s.condicionado, 1).total).toBe(economia(items, 1).total);
  });
  it('costo ideal con la fórmula de LOG 03 y sin inventar cuando falta la banda', () => {
    const it95 = (kmBanda: number | null): ItemCamion[] => [{ linea: linea(1, 95, { kmBanda }), cantidad: 95, yaFacturadas: 0, partes: [] }];
    expect(economia(it95(400), 1764).costoIdeal).toBe(800 * 1764);
    expect(economia(it95(null), 1764)).toMatchObject({ costoIdeal: null, m3SinBanda: 95 });
    expect(economia(it95(400), null).costoIdeal).toBeNull();
  });
});
