import { describe, expect, it } from 'vitest';
import { clasificarProducto, coberturaDe, repartirCobertura, reventaHasta90, iniciosPendientes, participacion, sumarClasificaciones, totalValorizado, tramoDeEspera, type ProductoCorte } from './composicion-stock';

const base: ProductoCorte = { id: 1, nombre: 'P', categoria: 'Colchones', familia: 'colchones', kanban: false, stock: 0, valor: 0, pendiente: 0, maximo: null, despachado90: 0, inicios: null };
const prod = (o: Partial<ProductoCorte>): ProductoCorte => ({ ...base, ...o });

describe('LOG 04 · clasificación (casos de aceptación del informe)', () => {
  it('stock 50 No Kanban y demanda 30 a $100: con pedido $3.000, sin pedido $2.000, total $5.000', () => {
    const c = clasificarProducto(prod({ stock: 50, valor: 5000, pendiente: 30 }));
    expect(c.conPedido.v).toBe(3000);
    expect(c.sinPedido.v).toBe(2000);
    expect(totalValorizado(c).v).toBe(5000);
  });

  it('stock 30 y demanda 50: con pedido $3.000, sin pedido $0, sin stock negativo', () => {
    const c = clasificarProducto(prod({ stock: 30, valor: 3000, pendiente: 50 }));
    expect(c.conPedido).toEqual({ u: 30, v: 3000 });
    expect(c.sinPedido).toEqual({ u: 0, v: 0 });
  });

  it('SKU Kanban con 130 unidades y máximo 100 a $100: Kanban $13.000, dentro $10.000, sobre el máximo $3.000, nada en No Kanban', () => {
    const c = clasificarProducto(prod({ kanban: true, stock: 130, valor: 13000, pendiente: 40, maximo: 100 }));
    expect(c.kanban.v).toBe(13000);
    expect(c.kDentro.v).toBe(10000);
    expect(c.kExceso.v).toBe(3000);
    expect(c.conPedido.u).toBe(0);
    expect(c.sinPedido.u).toBe(0);
  });

  it('Kanban sin máximo aprobado: queda como excepción, dentro + excedente no se inventan', () => {
    const c = clasificarProducto(prod({ kanban: true, stock: 10, valor: 1000, maximo: null }));
    expect(c.kSinMaximo.v).toBe(1000);
    expect(c.kDentro.v + c.kExceso.v).toBe(0);
  });

  it('No Kanban sin pedido que vendió ayer: todo el stock libre queda en sin pedido; sin despacho en 90 días es un subconjunto', () => {
    const vendioAyer = clasificarProducto(prod({ stock: 10, valor: 1000, pendiente: 0, despachado90: 5 }));
    expect(vendioAyer.sinPedido.v).toBe(1000);
    expect(vendioAyer.sinPedidoSinDespacho.v).toBe(0);
    const sinMov = clasificarProducto(prod({ stock: 10, valor: 1000, pendiente: 0, despachado90: 0 }));
    expect(sinMov.sinPedido.v).toBe(1000);
    expect(sinMov.sinPedidoSinDespacho.v).toBe(1000);
  });

  it('tres unidades con inicio 0, 5 y 11 días antes del corte: verde $100, amarillo $100, rojo $100', () => {
    const c = clasificarProducto(
      prod({ stock: 3, valor: 300, pendiente: 3, inicios: [{ cantidad: 1, inicio: '2026-11-30', dias: 0 }, { cantidad: 1, inicio: '2026-11-25', dias: 5 }, { cantidad: 1, inicio: '2026-11-19', dias: 11 }] })
    );
    expect(c.espera.verde.v).toBe(100);
    expect(c.espera.amarillo.v).toBe(100);
    expect(c.espera.rojo.v).toBe(100);
    expect(c.esperaSinInicio.u).toBe(0);
  });

  it('fecha de inicio desconocida no pasa a verde: va a la bolsa de excepciones', () => {
    const c = clasificarProducto(prod({ stock: 4, valor: 400, pendiente: 4, inicios: null }));
    expect(c.esperaSinInicio).toEqual({ u: 4, v: 400 });
    expect(c.espera.verde.u).toBe(0);
  });

  it('sin costo confiable no se convierte en $0: se informa aparte y no entra en ningún valor', () => {
    const c = clasificarProducto(prod({ stock: 25, valor: null, pendiente: 5 }));
    expect(c.sinValorar).toBe(25);
    expect(totalValorizado(c).v).toBe(0);
  });

  it('los tres grupos suman el total sin duplicados, y las participaciones suman 100 %', () => {
    const lista = [
      prod({ id: 1, kanban: true, stock: 100, valor: 4800, maximo: 80 }),
      prod({ id: 2, stock: 20, valor: 7900, pendiente: 10 }),
      prod({ id: 3, stock: 40, valor: 19500, pendiente: 0 }),
    ].map(clasificarProducto);
    const t = sumarClasificaciones(lista);
    const tot = totalValorizado(t);
    expect(tot.v).toBe(4800 + 7900 + 19500);
    const p = [t.kanban.v, t.conPedido.v, t.sinPedido.v].map((v) => participacion(v, tot.v)!);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
    expect(t.kDentro.v + t.kExceso.v).toBe(t.kanban.v);
  });

  it('tramos de espera: 0–4 verde, 5–10 amarillo, más de 10 rojo', () => {
    expect([0, 4, 5, 10, 11, 60].map(tramoDeEspera)).toEqual(['verde', 'verde', 'amarillo', 'amarillo', 'rojo', 'rojo']);
  });
});

describe('LOG 04 · reventa por cobertura', () => {
  const rev = (o: Partial<ProductoCorte>) => prod({ familia: 'reventa', diasObservados: 90, ...o });
  it('120 sin pedido, 1 por día, $100: 60 saludables, 30 alerta, 30 excedentes', () => {
    const c = clasificarProducto(rev({ stock: 120, valor: 12000, despachado90: 90 }));
    expect([c.reventaSaludable.v, c.reventaAlerta.v, c.reventaExcedente.v]).toEqual([6000, 3000, 3000]);
    expect(reventaHasta90(c)).toEqual({ u: 90, v: 9000 });
    expect(c.sinPedido).toEqual({ u: 30, v: 3000 });
    expect(totalValorizado(c)).toEqual({ u: 120, v: 12000 });
  });
  it('primero aparta lo que tiene pedido; los umbrales van solo sobre el resto', () => {
    const c = clasificarProducto(rev({ stock: 120, valor: 12000, pendiente: 40, despachado90: 90 }));
    expect([c.conPedido.u, c.reventaSaludable.u, c.reventaAlerta.u, c.sinPedido.u]).toEqual([40, 60, 20, 0]);
    expect(totalValorizado(c).v).toBe(12000);
  });
  it('sin salidas con historia: cobertura infinita y todo excedente', () => {
    const p = rev({ stock: 20, valor: 2000 });
    expect(coberturaDe(p)).toMatchObject({ diasSinPedido: Infinity, calidad: 'sin-salidas' });
    expect(clasificarProducto(p).reventaExcedente.u).toBe(20);
  });
  it('lanzamiento reciente o sin ingreso registrado: a revisar, dentro de sin pedido', () => {
    for (const diasObservados of [13, null]) {
      const c = clasificarProducto(rev({ stock: 31, valor: 3100, despachado90: 9, diasObservados }));
      expect(c.reventaRevisar.u).toBe(31);
      expect(c.sinPedido.u).toBe(31);
      expect(reventaHasta90(c).u).toBe(0);
    }
  });
  it('redondea hacia abajo y no pierde unidades', () => {
    expect(repartirCobertura(10, 0.05)).toEqual({ saludable: 3, alerta: 1, excedente: 6 });
    expect(repartirCobertura(120, 1)).toEqual({ saludable: 60, alerta: 30, excedente: 30 });
  });
  it('un sillón con salidas no entra en la tarjeta de reventa', () => {
    const c = clasificarProducto(prod({ familia: 'sillones', stock: 10, valor: 1000, despachado90: 90, diasObservados: 90 }));
    expect(reventaHasta90(c).u).toBe(0);
    expect(c.sinPedido.u).toBe(10);
  });
});

describe('LOG 04 · espera de las unidades con pedido', () => {
  it('empareja la unidad más vieja con la demanda más vieja y arranca en la mayor de las dos fechas', () => {
    const r = iniciosPendientes(
      [{ fecha: '2026-11-01', cantidad: 5 }, { fecha: '2026-11-20', cantidad: 5 }],
      [{ fecha: '2026-11-10', cantidad: 3 }, { fecha: '2026-11-15', cantidad: 4 }],
      '2026-11-30'
    );
    expect(r.map((x) => [x.cantidad, x.inicio, x.dias])).toEqual([
      [3, '2026-11-10', 20],
      [2, '2026-11-15', 15],
      [2, '2026-11-20', 10],
    ]);
  });

  it('una demanda posterior al ingreso de la unidad arranca con la demanda (no con el ingreso)', () => {
    const r = iniciosPendientes([{ fecha: '2026-01-01', cantidad: 1 }], [{ fecha: '2026-11-28', cantidad: 1 }], '2026-11-30');
    expect(r[0]).toMatchObject({ inicio: '2026-11-28', dias: 2 });
  });
});
