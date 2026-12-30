import { describe, expect, it } from 'vitest';
import type { AusenciaDotacion, LineaDotacion, PersonaDotacion } from '@/lib/dotacion';
import { generarPdfDotacion, type SlotPdf } from './dotacion-pdf';

const persona = (id: number): PersonaDotacion => ({ id, nombre: `Persona Con Nombre Largo ${id}`, area: 'Living', puesto: null });
const ausencia: AusenciaDotacion = { id: 1, pid: 1, tipo: 'Licencia médica', motivo: 'Baja por enfermedad', desde: '2026-12-28', hasta: '2026-12-31' };
const armar = (n: number) => {
  const lineas: LineaDotacion[] = Array.from({ length: n }, (_, i) => ({ id: `l${i}`, area: i % 2 ? 'Colchones' : 'Living', nombre: `Línea ${i}`, nota: '', puestos: [1, 2, 3].map((p) => ({ id: `l${i}-${p}`, rol: 'Operario' })) }));
  const slots: SlotPdf[] = lineas.flatMap((linea) => linea.puestos.map((puesto, i) => ({ linea, puesto, titular: i === 2 ? null : persona(i), ausencia: i === 1 ? ausencia : null, cubre: null, st: (['ok', 'falta', 'vac'] as const)[i]! })));
  return generarPdfDotacion({ dia: '2026-12-30', lineas, slots, libres: [persona(9)], ausentesSinPuesto: [{ nombre: 'Otra Persona', ausencia }] });
};

describe('PDF de Líneas y dotación', () => {
  it('entra siempre en una sola hoja A4 apaisada', () => {
    for (const n of [1, 18, 40]) {
      const doc = armar(n);
      expect(doc.getNumberOfPages()).toBe(1);
      expect([doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight()].map(Math.round)).toEqual([842, 595]);
    }
  });
  it('escribe lo que falta y no imprime que la licencia es médica', () => {
    const texto = armar(2).output();
    expect(texto).toContain('SIN CUBRIR');
    expect(texto).toContain('VACANTE');
    expect(texto).toContain('vuelve 01/01');
    expect(texto).not.toMatch(/m.dica/);
  });
});
