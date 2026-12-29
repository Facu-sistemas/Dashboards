import type { ClaseExclusividad } from '@/lib/kanban-cobertura';
import type { EstadoNivel, Niveles } from '@/lib/kanban-niveles';

/**
 * Propuesta dinámica de SKU Kanban (spec Martín 24/12). Núcleo puro. Solo PROPONE altas y bajas: nunca ejecuta ni toca el MTO.
 *  1) Elegibilidad: producto propio (no exclusivo confirmado, ni posible exclusivo, ni sin historial) con demanda y nivel calculable.
 *  2) Ranking por demanda de 90 días (a igual demanda, más clientes primero).
 *  3) Se suman candidatos hasta cubrir el objetivo de demanda elegible (~80 %) sin pasar el cupo de máximos (1.800). El que no cabe se salta
 *     y queda listado como "sin cupo", con la brecha de plazas: no se rellena con productos de demanda mínima, y no se escala ningún nivel con un factor uniforme.
 *  Hay dos escenarios (Martín y Gastón, 28/12): "propios" y "ampliado" (suma exclusivos confirmados y posibles, con demanda regular). La cobertura
 *  total usa en los dos el mismo denominador (toda la demanda de Colchones); la elegible cambia de denominador y no se compara entre escenarios.
 *  4) Lo ya Kanban que no entra en la selección es baja candidata; si además es exclusivo, "revisar baja" (distinguida del resto).
 */

export interface CandidatoKanban {
  id: number;
  nombre: string;
  categoria: string;
  /** Política actual: Kanban = sin la ruta MTO en Odoo. */
  kanban: boolean;
  clase: ClaseExclusividad;
  demanda90: number;
  nClientes12m: number;
  clientePrincipal: string | null;
  stock: number;
  /** Stock + OP factible − pendiente de entrega. */
  posicion: number;
  leadDias: number;
  leadOrigen: string;
  niveles: Niveles;
  /** Participación (0–100) del cliente principal en las unidades de 12 meses. */
  concentracion: number | null;
  /** Días y semanas (de 13) con al menos un pedido dentro de los 90 días. */
  diasConDemanda: number;
  semanasConDemanda: number;
  /** Motivo por el que se mantiene en Kanban por decisión tomada; null = se evalúa como el resto. */
  decision: string | null;
}

export type EscenarioKanban = 'propios' | 'ampliado';

export type AccionKanban = 'Mantener' | 'Evaluar alta' | 'Evaluar baja' | 'Revisar baja (exclusivo)' | 'Alta sin cupo' | 'Mantener (decisión)' | 'Revisar antes de alta';

export interface FilaPropuesta extends CandidatoKanban {
  /** true = forma parte del Kanban propuesto. */
  propuesto: boolean;
  accion: AccionKanban | null;
  motivo: string;
  /** Media diaria = demanda 90 ÷ 90. */
  mediaDiaria: number;
}

export interface ResumenPropuesta {
  nPropuestos: number;
  sumaMaximos: number;
  cupo: number;
  usoCupoPct: number | null;
  plazasLibres: number;
  /** Demanda de los propuestos ÷ demanda de todos los elegibles. */
  coberturaElegiblePct: number | null;
  /** Demanda de los propuestos ÷ demanda de TODOS los productos de Colchones (incluye exclusivos). */
  coberturaTotalPct: number | null;
  objetivoCoberturaPct: number;
  /** true si se llegó al objetivo de cobertura sin pasar el cupo. */
  alcanzaObjetivo: boolean;
  altas: number;
  bajas: number;
  mantienen: number;
  sinCupo: number;
  /** Unidades pedidas en 90 días: de los propuestos, de los elegibles de este escenario y de todo Colchones. */
  demandaCubierta: number;
  demandaElegible: number;
  demandaTotal: number;
  /** Plazas que faltarían para llegar al objetivo de cobertura sin límite de cupo (0 = alcanza). */
  brechaPlazas: number;
  /** Kanban actuales que se mantienen por decisión y no forman parte de la selección de este escenario. */
  mantenidosAparte: number;
  maximosAparte: number;
}

export interface ResultadoPropuesta {
  resumen: ResumenPropuesta;
  filas: FilaPropuesta[];
}

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

export function proponerKanban(candidatos: CandidatoKanban[], opts: { cupo: number; objetivoCoberturaPct: number; escenario?: EscenarioKanban; demandaTotal?: number; semanasMinExclusivo?: number }): ResultadoPropuesta {
  const ampliado = opts.escenario === 'ampliado';
  const esExclusivo = (c: CandidatoKanban) => c.clase === 'exclusivo-confirmado' || c.clase === 'posible-exclusivo';
  // La regularidad frena altas de exclusivos con pocos pedidos grandes; no saca a uno que ya es Kanban.
  const irregular = (c: CandidatoKanban) => esExclusivo(c) && !c.kanban && c.semanasConDemanda < (opts.semanasMinExclusivo ?? 0);
  const claseElegible = (c: CandidatoKanban) => c.clase === 'propio' || (ampliado && esExclusivo(c) && !irregular(c));
  // En el ampliado, lo que se mantiene por decisión entra primero.
  const fijo = (c: CandidatoKanban) => ampliado && c.kanban && c.decision !== null;
  const elegibles = candidatos.filter((c) => claseElegible(c) && c.niveles.conNivel && c.demanda90 > 0).sort((a, b) => Number(fijo(b)) - Number(fijo(a)) || b.demanda90 - a.demanda90 || b.nClientes12m - a.nClientes12m);
  const demandaElegible = elegibles.reduce((a, c) => a + c.demanda90, 0);
  const demandaTotal = opts.demandaTotal ?? candidatos.reduce((a, c) => a + c.demanda90, 0);
  const elegidos = new Set<number>();
  const sinCupo = new Set<number>();
  let uso = 0;
  let cubierta = 0;
  // Primero, los que hacen falta para llegar al objetivo si no hubiera cupo; solo esos compiten por las plazas. Así, cuando el cupo no alcanza,
  // no se rellena con productos de demanda mínima: queda la brecha a la vista.
  const necesarios: CandidatoKanban[] = [];
  let sinLimite = 0;
  let cubiertaSinLimite = 0;
  for (const c of elegibles) {
    if ((pct(cubiertaSinLimite, demandaElegible) ?? 0) >= opts.objetivoCoberturaPct) break;
    necesarios.push(c);
    sinLimite += c.niveles.maximo;
    cubiertaSinLimite += c.demanda90;
  }
  for (const c of necesarios) {
    if (uso + c.niveles.maximo > opts.cupo) {
      sinCupo.add(c.id);
      continue;
    }
    elegidos.add(c.id);
    uso += c.niveles.maximo;
    cubierta += c.demanda90;
  }
  const corteDemanda = Math.min(...elegibles.filter((c) => elegidos.has(c.id)).map((c) => c.demanda90));
  const filas: FilaPropuesta[] = candidatos.map((c) => {
    const propuesto = elegidos.has(c.id);
    let accion: AccionKanban | null = null;
    let motivo = '';
    if (propuesto && c.kanban) {
      accion = 'Mantener';
      motivo = fijo(c) ? c.decision! : 'Entra en la selección por demanda dentro del cupo';
    } else if (propuesto) {
      accion = 'Evaluar alta';
      motivo = `Demanda de 90 días de ${Math.round(c.demanda90)} unidades y ${c.nClientes12m} ${c.nClientes12m === 1 ? 'cliente' : 'clientes'} en 12 meses${esExclusivo(c) ? `; exclusivo con pedidos en ${c.semanasConDemanda} de 13 semanas, acordarlo con el cliente` : ''}`;
    } else if (c.kanban) {
      if (c.decision !== null) {
        accion = 'Mantener (decisión)';
        motivo = `${c.decision}. ${ampliado ? 'No entra por nivel o cupo: revisar' : 'Este escenario solo mide productos propios'}`;
      } else if (!ampliado && esExclusivo(c)) {
        accion = 'Revisar baja (exclusivo)';
        motivo = c.clase === 'exclusivo-confirmado' ? 'Exclusivo de cliente confirmado: no corresponde stock general' : 'Posible exclusivo de cliente: validar antes de mantenerlo';
      } else if (c.demanda90 <= 0) {
        accion = 'Evaluar baja';
        motivo = 'Sin pedidos en los últimos 90 días';
      } else if (c.clase === 'pendiente') {
        accion = 'Evaluar baja';
        motivo = 'Historial insuficiente para sostener un nivel';
      } else {
        accion = 'Evaluar baja';
        motivo = sinCupo.has(c.id) ? 'La selección ya cubre el objetivo o el cupo y este producto no entra' : 'Queda fuera de la selección que alcanza el objetivo de cobertura';
      }
    } else if (sinCupo.has(c.id)) {
      accion = 'Alta sin cupo';
      motivo = `Entraría por demanda pero su máximo (${c.niveles.maximo}) no cabe en el cupo restante`;
    } else if (c.demanda90 > 0 && c.demanda90 >= corteDemanda && (c.clase === 'pendiente' || (ampliado && irregular(c)))) {
      accion = 'Revisar antes de alta';
      motivo = c.clase === 'pendiente' ? 'Tiene demanda para entrar pero historial insuficiente' : `Exclusivo con demanda irregular: pedidos en ${c.semanasConDemanda} de 13 semanas (mínimo ${opts.semanasMinExclusivo})`;
    }
    return { ...c, propuesto, accion, motivo, mediaDiaria: c.demanda90 / 90 };
  });
  filas.sort((a, b) => b.demanda90 - a.demanda90);
  const altas = filas.filter((f) => f.accion === 'Evaluar alta').length;
  const bajas = filas.filter((f) => f.accion === 'Evaluar baja' || f.accion === 'Revisar baja (exclusivo)').length;
  const aparte = filas.filter((f) => f.accion === 'Mantener (decisión)');
  const cobElegible = pct(cubierta, demandaElegible);
  return {
    resumen: {
      nPropuestos: elegidos.size,
      sumaMaximos: uso,
      cupo: opts.cupo,
      usoCupoPct: pct(uso, opts.cupo),
      plazasLibres: opts.cupo - uso,
      coberturaElegiblePct: cobElegible,
      coberturaTotalPct: pct(cubierta, demandaTotal),
      objetivoCoberturaPct: opts.objetivoCoberturaPct,
      alcanzaObjetivo: cobElegible !== null && cobElegible >= opts.objetivoCoberturaPct,
      altas,
      bajas,
      mantienen: filas.filter((f) => f.accion === 'Mantener').length,
      sinCupo: sinCupo.size,
      demandaCubierta: cubierta,
      demandaElegible,
      demandaTotal,
      brechaPlazas: Math.max(0, sinLimite - opts.cupo),
      mantenidosAparte: aparte.length,
      maximosAparte: aparte.reduce((a, f) => a + (f.niveles.conNivel ? f.niveles.maximo : 0), 0),
    },
    filas,
  };
}

export interface SugeridoFabricar {
  cantidad: number;
  restriccion: string | null;
}

/** Cantidad a fabricar para llevar la posición al máximo, solo en rojo o amarillo, y con las restricciones del informe. */
export function cantidadSugerida(p: { estado: EstadoNivel | 'Sin nivel'; posicion: number; maximo: number; clase: ClaseExclusividad | null }): SugeridoFabricar {
  if (p.estado === 'Sin nivel') return { cantidad: 0, restriccion: 'Sin nivel validado: no se sugiere fabricar' };
  if (p.clase === 'exclusivo-confirmado' || p.clase === 'posible-exclusivo') return { cantidad: 0, restriccion: 'Exclusivo de cliente: revisar, no fabricar excedentes para stock' };
  if (p.estado === 'Rojo' || p.estado === 'Amarillo') return { cantidad: Math.max(0, Math.ceil(p.maximo - p.posicion)), restriccion: null };
  return { cantidad: 0, restriccion: null };
}
