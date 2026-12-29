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
  concentracion: null,
  diasConDemanda: 40,
  semanasConDemanda: 13,
  decision: null,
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

describe('escenario propios y exclusivos', () => {
  const opts = { cupo: 1800, objetivoCoberturaPct: 80, semanasMinExclusivo: 7 };
  const lista = () => [c(1, 900, 200, true, 'exclusivo-confirmado', 1), c(2, 600, 100, false, 'posible-exclusivo', 1), c(3, 500, 100, true), c(4, 100, 30, true)];
  it('suma exclusivos y mantiene el mismo denominador total', () => {
    const p = proponerKanban(lista(), { ...opts, escenario: 'propios' });
    const a = proponerKanban(lista(), { ...opts, escenario: 'ampliado' });
    expect(p.resumen.demandaTotal).toBe(a.resumen.demandaTotal);
    expect(p.filas.filter((f) => f.propuesto).map((f) => f.id)).toEqual([3]);
    expect(a.filas.filter((f) => f.propuesto).map((f) => f.id)).toEqual([1, 2, 3]);
    expect(a.filas.find((f) => f.id === 1)!.accion).toBe('Mantener');
    expect(a.filas.find((f) => f.id === 2)!.accion).toBe('Evaluar alta');
    expect(a.resumen.coberturaTotalPct!).toBeGreaterThan(p.resumen.coberturaTotalPct!);
  });
  it('en el ampliado una baja nunca es por exclusividad', () => {
    const a = proponerKanban([c(1, 900, 200, false), c(2, 5, 3, true, 'exclusivo-confirmado', 1)], { ...opts, escenario: 'ampliado' });
    expect(a.filas.find((f) => f.id === 2)!.accion).toBe('Evaluar baja');
    expect(a.filas.find((f) => f.id === 2)!.motivo).not.toMatch(/xclusivo/);
  });
  it('lo mantenido por decisión no es baja en propios (se informa aparte) y entra primero en el ampliado', () => {
    const corona = { ...c(1, 50, 200, true, 'exclusivo-confirmado', 1), decision: 'Decisión' };
    const p = proponerKanban([corona, c(2, 500, 100, true)], opts);
    expect(p.filas.find((f) => f.id === 1)!.accion).toBe('Mantener (decisión)');
    expect(p.resumen).toMatchObject({ bajas: 0, mantenidosAparte: 1, maximosAparte: 200, sumaMaximos: 100 });
    const a = proponerKanban([corona, c(2, 500, 100, true)], { ...opts, escenario: 'ampliado' });
    expect(a.filas.find((f) => f.id === 1)).toMatchObject({ propuesto: true, accion: 'Mantener' });
  });
  it('un exclusivo irregular o sin historial queda a revisar, no como alta', () => {
    const a = proponerKanban([c(1, 900, 200, false), { ...c(2, 950, 100, false, 'posible-exclusivo', 1), semanasConDemanda: 2 }, c(3, 950, 10, false, 'pendiente', 1)], { ...opts, escenario: 'ampliado' });
    expect(a.filas.filter((f) => f.accion === 'Revisar antes de alta').map((f) => f.id).sort()).toEqual([2, 3]);
    expect(a.resumen.altas).toBe(1);
  });
  it('no rellena el cupo con productos que no hacen falta para el objetivo', () => {
    const r = proponerKanban([c(1, 500, 150, false), c(2, 400, 100, false), c(3, 10, 5, false)], { cupo: 160, objetivoCoberturaPct: 80 });
    expect(r.filas.filter((f) => f.propuesto).map((f) => f.id)).toEqual([1]);
    expect(r.filas.find((f) => f.id === 3)!.accion).toBeNull();
  });
  it('sobre el cupo informa la brecha y no lo pasa', () => {
    const a = proponerKanban([c(1, 500, 150, false), c(2, 400, 100, false, 'exclusivo-confirmado', 1)], { ...opts, cupo: 200, escenario: 'ampliado' });
    expect(a.resumen.sumaMaximos).toBe(150);
    expect(a.resumen.brechaPlazas).toBe(50);
    expect(a.resumen.alcanzaObjetivo).toBe(false);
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
