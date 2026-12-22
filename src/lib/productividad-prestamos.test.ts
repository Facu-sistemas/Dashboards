import { describe, expect, it } from 'vitest';
import { aplicarPrestamos } from './productividad-prestamos';
import { calcularProductividad } from './productividad-calculo';
import { prestamosDelDia, type EstadoDotacion, type PersonaDotacion, type AusenciaDotacion } from './dotacion';
import type { PersonaProductividad, ProductividadPuestos } from './productividad-puestos';

const persona = (id: number, sector: 'living' | 'colchones', horas: Record<string, number>): PersonaProductividad => ({
  id, nombre: `P${id}`, puesto: 'Colaborador nivel 1', sector, departamento: sector, lider: false, horas, sinSalida: [],
});
const fotos = new Set(['2026-12-01', '2026-12-02']);

describe('aplicarPrestamos', () => {
  it('sin filas devuelve lo mismo', () => {
    const ps = [persona(1, 'living', { '2026-12-01': 8 })];
    expect(aplicarPrestamos(ps, [], new Set()).personas).toBe(ps);
  });
  it('mueve las horas del día prestado al sector de destino', () => {
    const { personas, resumen } = aplicarPrestamos(
      [persona(1, 'living', { '2026-12-01': 8, '2026-12-02': 7 })],
      [{ dia: '2026-12-01', empleadoId: 1, destino: 'colchones' }],
      fotos
    );
    expect(personas).toHaveLength(2);
    expect(personas[0]).toMatchObject({ sector: 'living', horas: { '2026-12-02': 7 } });
    expect(personas[1]).toMatchObject({ sector: 'colchones', prestadoDe: 'living', horas: { '2026-12-01': 8 } });
    expect(resumen.horasMovidas).toBe(8);
    expect(resumen.horasA.colchones).toBe(8);
    expect(resumen.personas).toBe(1);
  });
  it('ignora filas de días sin foto y destinos iguales al propio sector', () => {
    const { personas } = aplicarPrestamos(
      [persona(1, 'living', { '2026-12-05': 8, '2026-12-01': 6 })],
      [
        { dia: '2026-12-05', empleadoId: 1, destino: 'colchones' },
        { dia: '2026-12-01', empleadoId: 1, destino: 'living' },
      ],
      fotos
    );
    expect(personas).toHaveLength(1);
    expect(personas[0]!.horas).toEqual({ '2026-12-05': 8, '2026-12-01': 6 });
  });
  it('la productividad de cada sector cambia y la de planta no', () => {
    const base = (ps: PersonaProductividad[]): ProductividadPuestos => ({
      mes: '2026-12', hoy: '2026-12-10', personas: ps, responsables: { living: [], colchones: [], apoyo: [] }, ordenesSinSector: 0,
      prestamos: { disponible: true, primeraFoto: null, diasConFoto: 0, horasMovidas: 0, personas: 0, horasA: { living: 0, colchones: 0, apoyo: 0 } },
      produccion: [
        { dia: '2026-12-01', sector: 'living', producto: 'a', ordenes: 1, cantidad: 1, horas: 8, sinTiempo: 0, sospechoso: false },
        { dia: '2026-12-01', sector: 'colchones', producto: 'b', ordenes: 1, cantidad: 1, horas: 16, sinTiempo: 0, sospechoso: false },
      ],
    });
    const ps = [persona(1, 'living', { '2026-12-01': 8 }), persona(2, 'colchones', { '2026-12-01': 8 })];
    const antes = base(ps);
    const despues = base(aplicarPrestamos(ps, [{ dia: '2026-12-01', empleadoId: 1, destino: 'colchones' }], fotos).personas);
    expect(calcularProductividad(antes, 'colchones').pct).toBe(200);
    expect(calcularProductividad(despues, 'colchones').pct).toBe(100);
    expect(calcularProductividad(despues, 'colchones').fich).toBe(16);
    expect(calcularProductividad(despues, 'living').fich).toBe(0);
    expect(calcularProductividad(antes, 'planta').pct).toBe(calcularProductividad(despues, 'planta').pct);
    expect(calcularProductividad(despues, 'planta').personas).toBe(2);
  });
});

describe('prestamosDelDia', () => {
  const pers: PersonaDotacion[] = [
    { id: 1, nombre: 'Ana', area: 'Living', puesto: null },
    { id: 2, nombre: 'Beto', area: 'Colchones', puesto: null },
    { id: 3, nombre: 'Cami', area: 'Living', puesto: null },
  ];
  const est: EstadoDotacion = {
    lineas: [
      { id: 'c1', area: 'Colchones', nombre: 'Línea 1', nota: '', puestos: [{ id: 'c1-1', rol: 'Operario' }, { id: 'c1-2', rol: 'Operario' }] },
      { id: 'l1', area: 'Living', nombre: 'Línea 3', nota: '', puestos: [{ id: 'l1-1', rol: 'Operario' }] },
    ],
    asig: { 'c1-1': 1, 'c1-2': 2, 'l1-1': 3 },
    roles: {},
    cubre: {},
  };
  it('titular de otra área = préstamo', () => {
    const r = prestamosDelDia(est, pers, [], '2026-12-01');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ empleadoId: 1, origen: 'Living', destino: 'Colchones', tipo: 'titular' });
  });
  it('titular ausente no cuenta y su cobertura de otra área sí', () => {
    const aus: AusenciaDotacion[] = [
      { id: 10, pid: 2, tipo: 'Licencia', motivo: 'x', desde: '2026-12-01', hasta: '2026-12-03' },
      { id: 11, pid: 1, tipo: 'Licencia', motivo: 'x', desde: '2026-12-01', hasta: '2026-12-01' },
    ];
    const e2 = { ...est, cubre: { '10': 3 } };
    const r = prestamosDelDia(e2, pers, aus, '2026-12-01');
    // Ana ausente (no cuenta); Cami (Living) cubre a Beto en Colchones, pero ya es titular de Living: no se duplica.
    expect(r).toHaveLength(0);
    const e3 = { ...est, asig: { 'c1-2': 2 }, cubre: { '10': 3 } };
    const r3 = prestamosDelDia(e3, pers, aus, '2026-12-01');
    expect(r3).toHaveLength(1);
    expect(r3[0]).toMatchObject({ empleadoId: 3, destino: 'Colchones', tipo: 'cobertura' });
  });
});
