import { describe, expect, it } from 'vitest';
import { celdasDeHoja, objetivosDeCeldas, objetivosDeHojaAnual } from './cnc-objetivos';

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const LETRAS = 'CDEFGHIJKLMN';

/** Un bloque como el de la hoja "CNC": encabezado "Objetivos | año | meses", Empresa con =SUM y una fila por área. */
function bloque(celdas: Map<string, unknown>, fila: number, anio: number) {
  celdas.set(`0,${fila}`, 'Objetivos');
  celdas.set(`1,${fila}`, String(anio));
  MESES.forEach((m, i) => celdas.set(`${i + 2},${fila}`, m));
  celdas.set(`14,${fila}`, 'TOTAL');
  const areas: [string, number][] = [['Produccion', 4_000_000], ['Comercial', 1_500_000], ['Logistica ', 500_000]];
  celdas.set(`0,${fila + 1}`, 'Empresa');
  MESES.forEach((_, i) => celdas.set(`${i + 2},${fila + 1}`, `=SUM(${LETRAS[i]}${fila + 3}:${LETRAS[i]}${fila + 5})`));
  areas.forEach(([nombre, monto], k) => {
    celdas.set(`0,${fila + 2 + k}`, nombre);
    MESES.forEach((_, i) => celdas.set(`${i + 2},${fila + 2 + k}`, monto));
  });
}

describe('objetivosDeCeldas', () => {
  const celdas = new Map<string, unknown>();
  bloque(celdas, 0, 2026);
  bloque(celdas, 9, 2027);
  celdas.set('14,3', 'TOTAL'); // la palabra suelta que hay en la fila de Comercial no debe molestar

  it('lee el bloque del año pedido, con Empresa calculada desde su =SUM', () => {
    const o = objetivosDeCeldas(celdas, 2026);
    expect(o.empresa[1]).toBe(6_000_000);
    expect(o.empresa[12]).toBe(6_000_000);
    expect(o.duenos['Producción']![10]).toBe(4_000_000);
    expect(o.duenos['Comercial']![3]).toBe(1_500_000);
    expect(o.duenos['Logística']![7]).toBe(500_000);
    expect(o.duenos['Finanzas']).toBeUndefined();
  });

  it('lee el bloque 2027 sin mezclarlo con el de 2026', () => {
    celdas.set('2,11', 3_000_000); // Producción de enero 2027 distinto
    const o = objetivosDeCeldas(celdas, 2027);
    expect(o.duenos['Producción']![1]).toBe(3_000_000);
    expect(o.empresa[1]).toBe(5_000_000);
    expect(objetivosDeCeldas(celdas, 2026).empresa[1]).toBe(6_000_000);
  });

  it('un año que no está en la hoja no tiene objetivos', () => {
    expect(objetivosDeCeldas(celdas, 2028)).toEqual({ empresa: {}, duenos: {} });
  });

  it('si Empresa no está, suma los dueños', () => {
    const c = new Map<string, unknown>();
    c.set('0,0', 'Objetivos');
    c.set('1,0', '2026');
    MESES.forEach((m, i) => c.set(`${i + 2},0`, m));
    [['Produccion', 4_000_000], ['Comercial', 1_500_000]].forEach(([nombre, monto], k) => {
      c.set(`0,${1 + k}`, nombre);
      MESES.forEach((_, i) => c.set(`${i + 2},${1 + k}`, monto));
    });
    expect(objetivosDeCeldas(c, 2026).empresa[5]).toBe(5_500_000);
  });
});

describe('celdasDeHoja: estructura de la hoja', () => {
  const snapshot = (cells: Record<string, string>) =>
    Buffer.from(JSON.stringify({ sheets: [{ id: 's', name: 'CNC', cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, { content: v }])) }] })).toString('base64');
  const rev = (id: string, ...commands: object[]) => ({ revision_id: id, commands: JSON.stringify({ type: 'REMOTE_REVISION', commands }) });
  const esCnc = (n: string) => n === 'CNC';

  it('insertar filas arriba corre lo que había abajo (el bloque 2027 queda donde se ve en Odoo)', () => {
    const c = celdasDeHoja(
      snapshot({ A1: 'Objetivos', B1: '2026', A4: 'Objetivos', B4: '2027', O4: 'TOTAL' }),
      [rev('r1', { type: 'ADD_COLUMNS_ROWS', sheetId: 's', dimension: 'ROW', position: 'before', base: 2, quantity: 6 })],
      esCnc,
    )!;
    expect(c.get('0,9')).toBe('Objetivos');
    expect(c.get('1,9')).toBe('2027');
    expect(c.get('14,9')).toBe('TOTAL');
    expect(c.get('0,3')).toBeUndefined();
    expect(c.get('0,0')).toBe('Objetivos');
  });

  it('borrar contenido y borrar filas', () => {
    const c = celdasDeHoja(
      snapshot({ A1: 'a', A2: 'b', A3: 'c', B3: 'd' }),
      [
        rev('r1', { type: 'DELETE_CONTENT', sheetId: 's', target: [{ left: 0, right: 0, top: 1, bottom: 1 }] }),
        rev('r2', { type: 'REMOVE_COLUMNS_ROWS', sheetId: 's', dimension: 'ROW', elements: [0] }),
      ],
      esCnc,
    )!;
    expect(c.get('0,0')).toBeUndefined(); // A2 se borró y A1 salió
    expect(c.get('0,1')).toBe('c'); // A3 subió a la fila 2 (índice 1)
    expect(c.get('1,1')).toBe('d');
  });

  it('una revisión deshecha no se aplica', () => {
    const c = celdasDeHoja(
      snapshot({ A1: 'a' }),
      [
        rev('r1', { type: 'ADD_COLUMNS_ROWS', sheetId: 's', dimension: 'ROW', position: 'before', base: 0, quantity: 3 }),
        { revision_id: 'u1', commands: JSON.stringify({ type: 'REVISION_UNDONE', undoneRevisionId: 'r1' }) },
      ],
      esCnc,
    )!;
    expect(c.get('0,0')).toBe('a');
  });
});

describe('objetivosDeHojaAnual', () => {
  it('lee el bloque «Objetivos CNC» de una hoja que trae todos los objetivos del año', () => {
    const c = new Map<string, unknown>();
    c.set('0,0', 'Objetivos');
    c.set('1,0', 2027);
    c.set('0,32', 'Objetivos CNC');
    MESES.forEach((m, i) => c.set(`${i + 2},32`, m));
    c.set('0,33', 'Empresa');
    c.set('0,34', 'Produccion');
    c.set('0,35', 'Comercial ');
    c.set('0,36', 'Logistica ');
    for (let i = 0; i < 12; i++) {
      c.set(`${i + 2},33`, `=SUM(${LETRAS[i]}35:${LETRAS[i]}37)`);
      c.set(`${i + 2},34`, 4000000);
      c.set(`${i + 2},35`, 1500000);
      c.set(`${i + 2},36`, 500000);
    }
    const o = objetivosDeHojaAnual(c);
    expect(o.empresa[1]).toBe(6000000);
    expect(o.duenos['Producción']![12]).toBe(4000000);
    expect(o.duenos['Logística']![6]).toBe(500000);
  });

  it('sin la fila «Objetivos CNC» no hay objetivos', () => {
    expect(objetivosDeHojaAnual(new Map([['0,0', 'Objetivos']]))).toEqual({ empresa: {}, duenos: {} });
  });
});
