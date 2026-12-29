/**
 * Logística > Pendientes de despacho: detalle por pedido y producto. Lógica pura, sin Odoo.
 *
 * El stock físico de cada variante se reparte entre las líneas pendientes por orden de confirmación del pedido (FIFO). Es una asignación
 * VIRTUAL para saber qué se podría despachar: no es la reserva de Odoo ni la modifica. Los pedidos por aprobar van últimos, para no sacarle
 * stock a uno confirmado. Por construcción, lo disponible de una variante = min(pendiente, stock), la misma regla de las tarjetas.
 */

export interface LineaPendienteBase {
  id: number;
  productoId: number;
  /** Fecha y hora de confirmación (UTC, "YYYY-MM-DD HH:MM:SS"). */
  confirmacion: string;
  porAprobar: boolean;
  pendiente: number;
}

export function asignarStockFifo<T extends LineaPendienteBase>(lineas: T[], stock: Map<number, number>): (T & { disponible: number; falta: number })[] {
  const saldo = new Map(stock);
  return [...lineas]
    .sort((a, b) => Number(a.porAprobar) - Number(b.porAprobar) || a.confirmacion.localeCompare(b.confirmacion) || a.id - b.id)
    .map((l) => {
      const hay = Math.max(0, saldo.get(l.productoId) ?? 0);
      const disponible = Math.min(l.pendiente, hay);
      saldo.set(l.productoId, hay - disponible);
      return { ...l, disponible, falta: l.pendiente - disponible };
    });
}

/**
 * Cuánto restan en las tarjetas las líneas entregadas de más (pendiente negativo), que el detalle no lista: la tarjeta netea por variante.
 * Se calcula desde las líneas, no por diferencia contra la tarjeta, para que el control siga siendo un control.
 */
export function ajusteEntregadoDeMas(lineas: { productoId: number; pendiente: number; ue: number }[], stock: Map<number, number>): { pendiente: number; disponible: number } {
  const por = new Map<number, { pos: number; neg: number; ue: number }>();
  for (const l of lineas) {
    const a = por.get(l.productoId) ?? { pos: 0, neg: 0, ue: l.ue };
    if (l.pendiente > 0) a.pos += l.pendiente;
    else a.neg += l.pendiente;
    por.set(l.productoId, a);
  }
  const out = { pendiente: 0, disponible: 0 };
  for (const [id, a] of por) {
    if (a.neg === 0) continue;
    out.pendiente += a.neg * a.ue;
    const hay = stock.get(id) ?? 0;
    if (hay > 0) out.disponible += (Math.min(a.pos + a.neg, hay) - Math.min(a.pos, hay)) * a.ue;
  }
  return out;
}

export type EstadoLinea = 'Disponible' | 'Parcial' | 'Falta fabricar';
export const estadoDeLinea = (l: { disponible: number; falta: number }): EstadoLinea => (l.falta <= 0 ? 'Disponible' : l.disponible > 0 ? 'Parcial' : 'Falta fabricar');

export type EstadoOp = 'planificada' | 'vencida' | 'sin-planificar' | 'sin-op';
export interface OpAbierta {
  nombre: string;
  origen: string;
  productoId: number;
  /** Fecha planificada; null o 2100 = sin planificar. */
  fecha: string | null;
}
export interface OpDeLinea {
  estado: EstadoOp;
  fecha: string | null;
  nombre: string | null;
  /** `pedido` = la OP nombra a ese pedido; `variante` = OP abierta del mismo producto, solo de referencia. */
  vinculo: 'pedido' | 'variante' | null;
}

const esReal = (f: string | null): f is string => !!f && f < '2100-01-01';
const pedidosDe = (origen: string): string[] => origen.match(/S\d+/g) ?? [];

/** OP de referencia para lo que falta: primero la del propio pedido; si no hay, la más próxima de la variante que no sea de otro pedido. */
export function opDeLinea(pedido: string, productoId: number, ops: OpAbierta[], hoy: string): OpDeLinea {
  const delProducto = ops.filter((o) => o.productoId === productoId);
  const propias = delProducto.filter((o) => pedidosDe(o.origen).includes(pedido));
  const lista = propias.length ? propias : delProducto.filter((o) => pedidosDe(o.origen).length === 0);
  if (!lista.length) return { estado: 'sin-op', fecha: null, nombre: null, vinculo: null };
  const vinculo = propias.length ? 'pedido' : 'variante';
  const conFecha = lista.filter((o) => esReal(o.fecha)).sort((a, b) => a.fecha!.localeCompare(b.fecha!));
  const op = conFecha.find((o) => o.fecha! >= hoy) ?? conFecha[0];
  if (!op) return { estado: 'sin-planificar', fecha: null, nombre: lista[0]!.nombre, vinculo };
  return { estado: op.fecha! < hoy ? 'vencida' : 'planificada', fecha: op.fecha, nombre: op.nombre, vinculo };
}
