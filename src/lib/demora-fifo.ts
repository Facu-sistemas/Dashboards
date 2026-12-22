/**
 * Núcleo del indicador de demora de producción a remito (LOG-05), sin Odoo: asigna unidades despachadas a unidades fabricadas.
 *
 *  1. Trazabilidad directa: si el remito tiene unidad(es) con orden de producción conocida (cadena de movimientos de Odoo), consume
 *     de esa orden hasta su saldo (nunca más de lo producido).
 *  2. Lo que queda se asigna FIFO por producto: remitos en orden cronológico, cada uno toma de la orden terminada más vieja con saldo
 *     y terminada el mismo día o antes (nunca de una fabricación posterior).
 *  3. Lo que no encuentra fabricación (stock inicial, reventa, fabricado antes de la historia leída) queda "sin trazabilidad".
 * Una orden puede abastecer varios remitos y un remito puede consumir varias órdenes. Demora = fecha del remito − fecha de fin de la
 * orden, en días corridos, mínimo 0.
 */

export interface Fabricacion {
  id: number;
  nombre: string;
  /** Día (Argentina) en que terminó la orden. */
  fecha: string;
  cantidad: number;
}

export interface Despacho {
  id: number;
  remito: string;
  /** Día (Argentina) del remito. */
  fecha: string;
  cantidad: number;
  /** Órdenes de producción a las que Odoo une este renglón (puede estar vacío). */
  ordenes: number[];
}

export type Metodo = 'directo' | 'fifo';

export interface Asignacion {
  despacho: number;
  fabricacion: number;
  cantidad: number;
  dias: number;
  metodo: Metodo;
}

export interface ResultadoAsignacion {
  asignaciones: Asignacion[];
  /** Unidades de cada despacho que no se pudieron atar a ninguna fabricación. */
  sinTrazabilidad: { despacho: number; cantidad: number }[];
  /** Cantidad de violaciones (asignado > producido o > despachado). Tiene que ser siempre 0. */
  excesos: number;
}

const EPS = 1e-6;
export const diasEntre = (desde: string, hasta: string) => Math.max(0, Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000));

export function asignarFifo(fabricaciones: Fabricacion[], despachos: Despacho[]): ResultadoAsignacion {
  const fabs = [...fabricaciones].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
  const saldo = new Map(fabs.map((f) => [f.id, f.cantidad]));
  const porId = new Map(fabs.map((f) => [f.id, f]));
  const restoDe = new Map(despachos.map((d) => [d.id, d.cantidad]));
  const asignaciones: Asignacion[] = [];
  const ordenados = [...despachos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);

  const tomar = (d: Despacho, f: Fabricacion, metodo: Metodo) => {
    const resto = restoDe.get(d.id)!;
    const disp = saldo.get(f.id)!;
    const q = Math.min(resto, disp);
    if (q <= EPS) return;
    saldo.set(f.id, disp - q);
    restoDe.set(d.id, resto - q);
    asignaciones.push({ despacho: d.id, fabricacion: f.id, cantidad: q, dias: diasEntre(f.fecha, d.fecha), metodo });
  };

  // 1) Trazabilidad directa.
  for (const d of ordenados) {
    const candidatas = [...new Set(d.ordenes)].map((o) => porId.get(o)).filter((f): f is Fabricacion => !!f).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
    for (const f of candidatas) tomar(d, f, 'directo');
  }
  // 2) FIFO por producto, solo con fabricaciones terminadas hasta el día del remito.
  for (const d of ordenados) {
    for (const f of fabs) {
      if ((restoDe.get(d.id) ?? 0) <= EPS) break;
      if (f.fecha > d.fecha) break;
      if ((saldo.get(f.id) ?? 0) > EPS) tomar(d, f, 'fifo');
    }
  }

  const sinTrazabilidad = ordenados.map((d) => ({ despacho: d.id, cantidad: restoDe.get(d.id)! })).filter((x) => x.cantidad > EPS);

  // Validación: nada asignado por encima de lo producido ni de lo despachado.
  let excesos = 0;
  const usadoFab = new Map<number, number>();
  const usadoDes = new Map<number, number>();
  for (const a of asignaciones) {
    usadoFab.set(a.fabricacion, (usadoFab.get(a.fabricacion) ?? 0) + a.cantidad);
    usadoDes.set(a.despacho, (usadoDes.get(a.despacho) ?? 0) + a.cantidad);
  }
  for (const [id, u] of usadoFab) if (u > porId.get(id)!.cantidad + EPS) excesos++;
  for (const d of despachos) if ((usadoDes.get(d.id) ?? 0) > d.cantidad + EPS) excesos++;
  return { asignaciones, sinTrazabilidad, excesos };
}
