import { hoyArgentina } from '@/lib/calidad-sgc-mes';
import { CONTROLES_DEFAULT as C, ISC_TARGET, computeSnapshot, isc } from '@/components/comercial/cartera-clientes-calc';
import { fmtNum } from './calculos-comercial';
import { corteDelMes, inicioConHistorial } from './calculos-cartera';
import { datosCartera } from './cartera-datos';
import type { Resolver } from './tipos';

/** El ISC pondera la categoría sobre todo el historial, como siempre; la pestaña pasó su ventana por defecto a 12 meses (15/12/2026) y ya no muestra el ISC. */
const PARETO = 'all';

/**
 * Salud de cliente (%): el ISC (índice de salud de la cartera) de Comercial > Salud de la Cartera, con los controles por defecto de esa pestaña
 * (activo = compró en los últimos 90 días por más de $1.000.000, dormido desde 180 días). Cada cliente suma según su categoría (A, B o C) y
 * su estado (activo, nuevo, dormido; el perdido no suma) sobre el máximo posible. Se mide al fin de cada mes, así que tiene historia.
 * El objetivo es el de la pestaña (80%).
 */
export const saludCartera: Resolver = async ({ mes }) => {
  const hoy = hoyArgentina();
  if (mes > hoy.slice(0, 7)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const { byClient, minDate } = await datosCartera();
  const ds = corteDelMes(mes, hoy);
  const desde = inicioConHistorial(minDate, C.umbralDormido);
  if (ds < desde) {
    return { valor: null, detalle: `El historial de pedidos arranca el ${minDate}: antes del ${desde} no se puede distinguir un cliente dormido de uno perdido` };
  }
  const snap = computeSnapshot(byClient, minDate, ds, C.periodoActivo, C.montoMinimo, C.umbralDormido, PARETO);
  const n: Record<string, number> = { Activo: 0, Nuevo: 0, Dormido: 0, Perdido: 0 };
  for (const c of snap.clientStats) n[c.estado] = (n[c.estado] ?? 0) + 1;
  return {
    valor: isc(snap) * 100,
    objetivo: ISC_TARGET * 100,
    detalle: `Al ${ds}: ${fmtNum(n.Activo!)} activos, ${fmtNum(n.Nuevo!)} nuevos, ${fmtNum(n.Dormido!)} dormidos y ${fmtNum(n.Perdido!)} perdidos. El puntaje pesa cada cliente por su categoría (A, B, C) y estado; los perdidos no suman. Mismos parámetros por defecto que la pestaña (pedidos confirmados, ${C.periodoActivo} días, mínimo $${fmtNum(C.montoMinimo)}).`,
  };
};
