import { describe, expect, it } from 'vitest';
import { cantidadSugerida, proponerKanban, type CandidatoKanban } from './kanban-propuesta';

const c = (id: number, demanda90: number, max: number, kanban: boolean, clase: CandidatoKanban['clase'] = 'propio', clientes = 10): CandidatoKanban => ({
  id,
  nombre: `P${id}`,
  categoria: 'Espuma',
  kanban,
  clase,
  demanda90,
  nClientes12m: clientes,
  clientePrincipal: null,
  stock: 0,
  posicion: 0,
  leadDias: 3,
  leadOrigen: 'supuesto',
  niveles: { conNivel: demanda90 > 0, demandaMedia: demanda90 / 90, seguridad: 0, puntoPedido: max, maximo: max },
});

describe('propuesta de SKU Kanban', () => {
  it('suma candidatos por demanda hasta el objetivo y marca altas y bajas', () => {
    const r = proponerKanban(
      [c(1, 500, 100, true), c(2, 300, 80, false), c(3, 150, 40, false), c(4, 50, 30, true)],
      { cupo: 1800, objetivoCoberturaPct: 80 }
    );
    // 500 + 300 = 800 de 1000 = 80 %
    expect(r.filas.filter((f) => f.propuesto).map((f) => f.id)).toEqual([1, 2]);
    expect(r.filas.find((f) => f.id === 2)!.accion).toBe('Evaluar alta');
    expect(r.filas.find((f) => f.id === 4)!.accion).toBe('Evaluar baja');
    expect(r.resumen).toMatchObject({ nPropuestos: 2, sumaMaximos: 180, altas: 1, bajas: 1, mantienen: 1 });
    expect(r.resumen.coberturaElegiblePct).toBeCloseTo(80, 5);
    expect(r.resumen.alcanzaObjetivo).toBe(true);
  });
  it('un exclusivo ya Kanban es revisar baja y nunca se propone', () => {
    const r = proponerKanban([c(1, 900, 100, true, 'exclusivo-confirmado'), c(2, 100, 20, false)], { cupo: 1800, objetivoCoberturaPct: 80 });
    expect(r.filas.find((f) => f.id === 1)!.accion).toBe('Revisar baja (exclusivo)');
    expect(r.filas.find((f) => f.id === 1)!.propuesto).toBe(false);
    // cobertura total incluye al exclusivo en el denominador
    expect(r.resumen.coberturaTotalPct).toBeCloseTo(10, 5);
  });
  it('si no cabe en el cupo se salta y queda sin cupo; no se escala', () => {
    const r = proponerKanban([c(1, 500, 150, false), c(2, 400, 100, false), c(3, 100, 30, false)], { cupo: 190, objetivoCoberturaPct: 99 });
    expect(r.filas.filter((f) => f.propuesto).map((f) => f.id)).toEqual([1, 3]);
    expect(r.filas.find((f) => f.id === 2)!.accion).toBe('Alta sin cupo');
    expect(r.resumen.sumaMaximos).toBe(180);
  });
  it('sin demanda un Kanban actual es baja y no entra', () => {
    const r = proponerKanban([c(1, 0, 0, true), c(2, 100, 20, false)], { cupo: 1800, objetivoCoberturaPct: 80 });
    expect(r.filas.find((f) => f.id === 1)!.accion).toBe('Evaluar baja');
    expect(r.filas.find((f) => f.id === 1)!.motivo).toMatch(/Sin pedidos/);
  });
});

describe('cantidad sugerida', () => {
  it('rojo o amarillo lleva la posición al máximo', () => {
    expect(cantidadSugerida({ estado: 'Rojo', posicion: 10, maximo: 100, clase: 'propio' }).cantidad).toBe(90);
    expect(cantidadSugerida({ estado: 'Amarillo', posicion: 60, maximo: 100, clase: 'propio' }).cantidad).toBe(40);
  });
  it('verde y lila no fabrican; sin nivel y exclusivos tampoco, con la restricción dicha', () => {
    expect(cantidadSugerida({ estado: 'Verde', posicion: 60, maximo: 100, clase: 'propio' }).cantidad).toBe(0);
    expect(cantidadSugerida({ estado: 'Lila', posicion: 160, maximo: 100, clase: 'propio' }).cantidad).toBe(0);
    expect(cantidadSugerida({ estado: 'Sin nivel', posicion: 0, maximo: 0, clase: 'propio' }).restriccion).toMatch(/Sin nivel/);
    const ex = cantidadSugerida({ estado: 'Rojo', posicion: 0, maximo: 100, clase: 'exclusivo-confirmado' });
    expect(ex.cantidad).toBe(0);
    expect(ex.restriccion).toMatch(/Exclusivo/);
  });
});
