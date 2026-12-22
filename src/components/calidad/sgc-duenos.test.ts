import { describe, expect, it } from 'vitest';
import { abiertasPorDueno, duenoDe } from './sgc-duenos';
import type { Hallazgo } from './sgc-types';

describe('duenoDe', () => {
  it('agrupa los responsables de la planilla por dueño', () => {
    const casos: [string, string][] = [
      ['Espumado', 'produccion'],
      ['Líder Almacenes MP-I-PP/ Abastecimiento Interno', 'produccion'],
      ['Líder Almacenes MP-I-PP / Abastecimiento interno', 'produccion'],
      ['Producción living', 'produccion'],
      ['Producción colchones', 'produccion'],
      ['Producción', 'produccion'],
      ['Planificación', 'produccion'],
      ['Of. técnica', 'comercial'],
      ['Logística', 'logistica'],
      ['Deposito logística', 'logistica'],
      ['Compras', 'administracion'],
    ];
    for (const [r, d] of casos) expect(duenoDe(r), r).toBe(d);
    expect(duenoDe('Otra cosa')).toBeNull();
  });
});

describe('abiertasPorDueno', () => {
  const h = (responsable: string, estado: Hallazgo['estado']) => ({ responsable, estado }) as Hallazgo;
  it('no cuenta lo finalizado', () => {
    const r = abiertasPorDueno([h('Compras', 'finalizado'), h('Compras', 'en_proceso'), h('Espumado', 'sin_tratamiento'), h('Quién sabe', 'en_proceso')]);
    expect(r.administracion.abiertas).toBe(1);
    expect(r.produccion).toMatchObject({ abiertas: 1, sin: 1, proc: 0 });
    expect(r.comercial.abiertas).toBe(0);
    expect(r['sin-dueno'].abiertas).toBe(1);
  });
});
