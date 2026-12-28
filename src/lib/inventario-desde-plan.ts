// Inventario inmovilizado con la cuenta del Plan de ventas y compras MP: pasa cada insumo del plan (materia prima y reventa, en vivo con
// Odoo) al formato de fila que usa el tablero (nombres cortos de la foto de escenarios). Función pura: corre en el navegador y se prueba.
import type { FilaBase, Grupo, Motivo } from './inventario-inmovilizado-calc';
import type { Estado, FilaInsumo, PlanComprasMp } from './plan-compras-mp-tipos';

/** fa = lo que falta para llegar a la seguridad, en $ (faltaPesos del plan; 0 si no está bajo seguridad). */
export type FilaInv = FilaBase & { cost: number; vp: number; fa: number };

const GRUPO: Record<Estado, Grupo> = {
  'Bajo seguridad · hay que pedir': 'ss',
  'Bajo seguridad · cubierto con OC': 'ss',
  'Bajo punto de pedido': 'rop',
  'En rango': 'ok',
  Exceso: 'ex',
  Agotándose: 'ag',
  'Sin consumo': 'sc',
  'Sin consumo ni stock': 'no',
  'Nuevo · sin historia': 'nv',
};

const MOTIVO: Record<string, Motivo> = {
  'Sin movimiento 3+ meses': 'sinmov',
  'Línea discontinuada': 'disc',
  'Exceso que no se absorbe en un año': 'noabs',
  'Se absorbe consumiendo': 'abs',
};

const UN: Record<string, string> = { Unidades: 'u', Unidad: 'u', Metros: 'm', Kilogramos: 'kg', Kg: 'kg' };

/** Índice del mes de referencia: el próximo mes completo (si el primero del horizonte es parcial, el siguiente). */
export function mesReferencia(plan: Pick<PlanComprasMp, 'meses'>): number {
  return plan.meses[0] && plan.meses[0].factor < 0.999 ? 1 : 0;
}

/** Categoría como se muestra: la de materia prima tal cual, la de reventa con el prefijo «Reventa / ». */
export function categoriaPlan(f: Pick<FilaInsumo, 'tipo' | 'categoria'>): string {
  return f.tipo === 'Reventa' ? `Reventa / ${f.categoria}` : f.categoria;
}

export function filaDesdePlan(f: FilaInsumo, iSig: number, nHist: number): FilaInv {
  const cost = f.costo || 0;
  const u = Math.max(0, f.stock);
  const vp = Math.max(0, f.stockPesos);
  const oe = Math.max(0, f.ocEnCamino);
  const cm = f.consumo[iSig] ?? 0; // consumo mensual proyectado
  // Máximo de política = punto de pedido + 1 mes de consumo (el mismo contra el que el plan marca «Exceso»). No se usa f.maximo,
  // que es lo que va a Odoo y puede venir inflado por el lote mínimo de compra o redondeado al múltiplo.
  const c1 = cm;
  const m = MOTIVO[f.motivoInmovilizado] ?? '';
  const im = Math.max(0, f.sobraPesos);
  return {
    s: f.nombre,
    c: categoriaPlan(f),
    k: f.clase,
    g: GRUPO[f.estado] ?? 'nv',
    u,
    v: vp,
    vp,
    cost,
    co: cost,
    ss: f.seguridadU,
    pp: f.puntoPedidoU,
    mx: f.puntoPedidoU + cm,
    c1,
    cm,
    pos: u + oe,
    oe,
    oc: oe * cost,
    // Compras en curso además de lo que ya está en camino: lo que el plan propone emitir en los próximos 3 meses.
    c3: (f.ocEmitirPesos ?? []).slice(0, 3).reduce((a, x) => a + (x || 0), 0),
    em: f.ocEmitir[0] ?? 0,
    id: (f.seguridadU + cm / 2) * cost,
    im,
    fa: Math.max(0, f.faltaPesos || 0),
    m,
    smv: m === 'sinmov' ? vp : 0,
    cr: f.consumoHistorico * cost * (12 / (nHist || 4)),
    sp: vp,
    cob: cm > 0 ? Math.round((u / cm) * 10) / 10 : null,
    o: f.origen,
    un: UN[f.unidad] ?? f.unidad,
  };
}

export function filasDesdePlan(plan: Pick<PlanComprasMp, 'meses' | 'filas' | 'historia'>): FilaInv[] {
  const iSig = mesReferencia(plan);
  const nHist = plan.historia.meses.length || 4;
  return plan.filas.map((f) => filaDesdePlan(f, iSig, nHist));
}
