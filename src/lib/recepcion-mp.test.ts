import { describe, expect, it } from 'vitest';
import { ENCABEZADOS, armarFila, calcularIram15, leerCantidad, recepcionSchema, sumarBultos } from './recepcion-mp';

const base = {
  id: '3f2b8c1e-5d4a-4b6f-9a7c-1e2d3c4b5a69',
  fechaIngreso: '2026-12-09',
  lote: 'wh/in/03532',
  responsable: ' ANA PEREZ ',
  remito: '00005103',
  proveedor: 'PROVEEDOR SA',
  producto: 'BISAGRA',
  cantidadesPorBulto: [100, 100, 100],
  controlCantidad: true,
  fechaControlCantidad: '2026-12-09',
  controlCalidad: false,
  fechaControlCalidad: '',
  rechazos: [{ posible: true, problema: 'Golpe', apruebaOT: false }],
};

describe('recepción MP', () => {
  it('IRAM 15 da lo mismo que las filas ya cargadas en la hoja', () => {
    const casos: [number, number][] = [[35, 5], [80, 5], [150, 8], [220, 13], [300, 20], [750, 32], [981.35, 32], [1500, 50], [2113.65, 50], [4400, 80], [15000, 125], [40000, 200]];
    for (const [cant, m] of casos) expect(calcularIram15(cant)?.m).toBe(m);
    expect(calcularIram15(1)).toEqual({ m: 1, re: 1 });
    expect(calcularIram15(0.5)).toEqual({ m: 2, re: 1 });
    expect(calcularIram15(35001)).toEqual({ m: 200, re: 11 });
    expect(calcularIram15(0)).toBeNull();
  });

  it('arma la fila A..AT con los bloques que no aplican vacíos', () => {
    const fila = armarFila(recepcionSchema.parse(base));
    expect(ENCABEZADOS).toHaveLength(46);
    expect(fila).toHaveLength(46);
    expect(fila.slice(0, 13)).toEqual(['2026-12-09', 'WH/IN/03532', 'ANA PEREZ', '00005103', 'PROVEEDOR SA', 'BISAGRA', 3, 300, 'SÍ', '2026-12-09', 'NO', '', 20]);
    // 300 unidades → Re = 2: dos bloques con dato y nueve vacíos.
    expect(fila.slice(13, 19)).toEqual(['SÍ', 'Golpe', 'NO', 'NO', '', 'NO']);
    expect(fila.slice(19).every((c) => c === '')).toBe(true);
  });

  it('rechaza bultos en cero, lote vacío y fechas imposibles', () => {
    expect(recepcionSchema.safeParse({ ...base, cantidadesPorBulto: [5, 0] }).success).toBe(false);
    expect(recepcionSchema.safeParse({ ...base, lote: 'WH/IN/' }).success).toBe(false);
    expect(recepcionSchema.safeParse({ ...base, fechaIngreso: '2026-02-31' }).success).toBe(false);
  });

  it('lee cantidades con coma o punto', () => {
    expect(leerCantidad('981,35')).toBe(981.35);
    expect(leerCantidad('1.234,5')).toBe(1234.5);
    expect(leerCantidad('12.5')).toBe(12.5);
    expect(leerCantidad('1.2.3')).toBeNull();
    expect(leerCantidad('1.500')).toBeNull();
    expect(leerCantidad('')).toBeNull();
    expect(sumarBultos([0.1, 0.2])).toBe(0.3);
  });
});
