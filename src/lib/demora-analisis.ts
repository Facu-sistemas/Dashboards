import { agregarAlGrupo, estadisticas, grupoVacio, type EstadisticaDemora } from './demora-grupos';

/**
 * Análisis adicional de la demora de producción a remito (LOG-05 / PRO-08), sin Odoo y sin tocar el número principal:
 *  - separa lo fabricado PARA UN PEDIDO de venta de lo fabricado PARA STOCK (el stock debería ser 0);
 *  - marca las unidades "sin cierre" (demora tan larga que casi seguro es consignación, remito sin cerrar o stock viejo) y calcula el promedio sin ellas;
 *  - mide la dispersión: desvío estándar y rango entre el percentil 10 y el 90.
 */

/** Más de estos días entre fabricación y remito se considera "sin cierre": queda marcado y fuera del promedio alternativo (el principal no cambia). */
export const UMBRAL_SIN_CIERRE_DIAS = 60;

export type OrigenFabricacion = 'pedido' | 'stock';

/** Una orden de producción es "para pedido" si su origen cita un pedido de venta (S12345); OP/… (reposición), sin origen o manual = stock. */
export function origenDeOrden(origin: string | false | null | undefined): OrigenFabricacion {
  return /(^|[\s,])S\d+/.test(origin || '') ? 'pedido' : 'stock';
}

export interface LineaAnalisis {
  dias: number;
  cant: number;
  origen: OrigenFabricacion;
}

/** Percentil (0-1) ponderado por unidades: la menor demora tal que al menos p de las unidades salió en ese plazo o antes. */
export function percentilPonderado(lineas: Pick<LineaAnalisis, 'dias' | 'cant'>[], p: number): number | null {
  const validas = lineas.filter((l) => l.cant > 0);
  const total = validas.reduce((a, l) => a + l.cant, 0);
  if (!(total > 0)) return null;
  const orden = [...validas].sort((a, b) => a.dias - b.dias);
  const meta = p * total;
  let acum = 0;
  for (const l of orden) {
    acum += l.cant;
    if (acum >= meta - 1e-9) return l.dias;
  }
  return orden[orden.length - 1]!.dias;
}

export interface AnalisisDemora {
  todas: EstadisticaDemora;
  pedido: EstadisticaDemora;
  stock: EstadisticaDemora;
  /** Unidades con demora mayor al umbral "sin cierre". */
  sinCierreUnidades: number;
  /** % de las unidades vinculadas que están sin cierre. */
  sinCierrePct: number | null;
  /** Estadística de todo lo que NO está sin cierre. */
  sinCierre: EstadisticaDemora;
  /** Promedio de las unidades "para pedido" que no están sin cierre. */
  pedidoSinCierre: EstadisticaDemora;
  p10: number | null;
  p50: number | null;
  p90: number | null;
}

export function analizarDemora(lineas: LineaAnalisis[], umbral = UMBRAL_SIN_CIERRE_DIAS): AnalisisDemora {
  const g = { todas: grupoVacio(), pedido: grupoVacio(), stock: grupoVacio(), cerradas: grupoVacio(), pedidoCerradas: grupoVacio() };
  let sinCierreUnidades = 0;
  for (const l of lineas) {
    if (!(l.cant > 0)) continue;
    agregarAlGrupo(g.todas, l.dias, l.cant);
    agregarAlGrupo(l.origen === 'pedido' ? g.pedido : g.stock, l.dias, l.cant);
    if (l.dias > umbral) sinCierreUnidades += l.cant;
    else {
      agregarAlGrupo(g.cerradas, l.dias, l.cant);
      if (l.origen === 'pedido') agregarAlGrupo(g.pedidoCerradas, l.dias, l.cant);
    }
  }
  const todas = estadisticas(g.todas);
  return {
    todas,
    pedido: estadisticas(g.pedido),
    stock: estadisticas(g.stock),
    sinCierreUnidades,
    sinCierrePct: g.todas.n > 0 ? (sinCierreUnidades / g.todas.n) * 100 : null,
    sinCierre: estadisticas(g.cerradas),
    pedidoSinCierre: estadisticas(g.pedidoCerradas),
    p10: percentilPonderado(lineas, 0.1),
    p50: percentilPonderado(lineas, 0.5),
    p90: percentilPonderado(lineas, 0.9),
  };
}
