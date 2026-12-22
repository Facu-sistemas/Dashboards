import { describe, expect, it } from 'vitest';
import { accionesACsv, filasAcciones } from './acciones-export';
import { generarPdfAcciones } from '@/components/tablero-central/acciones-pdf';
import { INDICADORES } from './catalogo';
import type { Accion } from '@/lib/supabase/tablero-central-acciones';

const mk = (indicadorId: string, texto: string, estado: Accion['estado'], fecha: string | null): Accion => ({
  id: crypto.randomUUID(), indicadorId, texto, estado, fecha, responsable: 'Ana Pérez', creadoPor: 'dev', actualizadoPor: 'dev', actualizadoEn: '2026-12-21T10:00:00Z',
});

describe('exportar acciones', () => {
  const ultimo = INDICADORES.filter((i) => i.area === 'com')[0]!;
  const otro = INDICADORES.filter((i) => i.area === 'log')[1]!;
  const acciones = [mk(otro.id, 'Revisar "demoras" con\nLogística; urgente', 'en_curso', '2020-01-01'), mk(ultimo.id, 'Primera', 'terminada', '2026-12-30')];

  it('ordena por el orden del tablero y arma el código del indicador', () => {
    const f = filasAcciones(acciones);
    expect(f[0]![0]).toBe('COM-01');
    expect(f[1]![0]).toBe('LOG-02');
    expect(f[1]![3]).toContain('demoras');
    expect(f[1]![4]).toBe('Ana Pérez');
    expect(f[1]![6]).toContain('(vencida)');
    expect(f[0]![6]).not.toContain('vencida');
  });
  it('CSV con BOM, separador ; y comillas escapadas', () => {
    const csv = accionesACsv(acciones);
    expect(csv.startsWith('\uFEFF"Código";"Indicador"')).toBe(true);
    expect(csv).toContain('"Revisar ""demoras"" con Logística; urgente"');
    expect(csv.split('\r\n')).toHaveLength(3);
  });
  it('PDF se genera, con y sin acciones', () => {
    for (const lista of [acciones, []]) {
      const doc = generarPdfAcciones(lista);
      expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
      expect((doc.output('arraybuffer') as ArrayBuffer).byteLength).toBeGreaterThan(2000);
    }
  });
});
