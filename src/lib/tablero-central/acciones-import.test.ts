import { describe, expect, it } from 'vitest';
import { accionesACsv } from './acciones-export';
import { fechaAIso, leerFilasAcciones, parsearCsv } from './acciones-import';
import { INDICADORES } from './catalogo';
import type { Accion } from '@/lib/supabase/tablero-central-acciones';

const ind = INDICADORES.filter((i) => i.area === 'log')[1]!;
const original: Accion = {
  id: crypto.randomUUID(), indicadorId: ind.id, texto: 'Revisar "demoras" con\nLogística; urgente', estado: 'en_curso', fecha: '2026-12-30',
  responsable: 'Ana Pérez', creadoPor: 'dev', actualizadoPor: 'dev', actualizadoEn: '2026-12-21T10:00:00Z',
};

describe('importar acciones', () => {
  it('lee de vuelta lo que exporta la descarga (ida y vuelta)', () => {
    const r = leerFilasAcciones(parsearCsv(accionesACsv([original])));
    expect(r.errores).toEqual([]);
    expect(r.acciones).toEqual([{ indicadorId: ind.id, texto: 'Revisar "demoras" con Logística; urgente', estado: 'en_curso', fecha: '2026-12-30', responsable: 'Ana Pérez' }]);
  });
  it('acepta columnas mínimas, separador coma y estado/fecha vacíos', () => {
    const r = leerFilasAcciones(parsearCsv('Indicador,Acción\n' + `"${ind.nombre}",Hacer algo`));
    expect(r.acciones[0]).toMatchObject({ indicadorId: ind.id, texto: 'Hacer algo', estado: 'pendiente', fecha: null, responsable: null });
  });
  it('informa las filas inválidas sin frenar las buenas', () => {
    const csv = 'Código;Acción;Estado;Fecha\nLOG-02;Buena;Terminada;01/02/2027\nXXX-99;Mala;;\nLOG-02;Otra;Rara;\nLOG-02;Fecha;;31/02/2027';
    const r = leerFilasAcciones(parsearCsv(csv));
    expect(r.acciones).toHaveLength(1);
    expect(r.errores).toHaveLength(3);
    expect(r.errores[0]).toContain('Fila 3');
  });
  it('fechas', () => {
    expect(fechaAIso('09/01/2027 (vencida)')).toBe('2027-01-09');
    expect(fechaAIso('2027-01-09')).toBe('2027-01-09');
    expect(fechaAIso('30/02/2027')).toBeNull();
  });
  it('sin columnas reconocibles avisa', () => {
    expect(leerFilasAcciones([['a', 'b']]).errores[0]).toContain('columnas');
  });
});
