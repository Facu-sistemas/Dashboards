import { hoyArgentina } from '@/lib/calidad-sgc-mes';
import { CONTROLES_DEFAULT as C, movimientosMensuales } from '@/components/comercial/cartera-clientes-calc';
import { fmtNum } from './calculos-comercial';
import { corteDelMes, inicioConHistorial, metaClientesActivos } from './calculos-cartera';
import { datosCartera } from './cartera-datos';
import type { Resolver } from './tipos';

const SIN_HISTORIAL = 'Todavía no hay historial de pedidos suficiente para medir clientes activos en ese mes';

/**
 * Clientes activos vs meta (%): el "objetivo principal" de Comercial > Salud de la Cartera. Clientes activos al cierre del mes (compraron en
 * los últimos 90 días por más de $1.000.000) ÷ meta, donde la meta es el promedio de los cierres de los meses anteriores de la ventana de 12
 * meses, +10%. Usa la misma función de movimientos de la pestaña, así los números coinciden.
 */
export const clientesActivosMeta: Resolver = async ({ mes }) => {
  const hoy = hoyArgentina();
  if (mes > hoy.slice(0, 7)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const { byClient, minDate } = await datosCartera();
  const ds = corteDelMes(mes, hoy);
  if (ds < inicioConHistorial(minDate, C.umbralDormido)) return { valor: null, detalle: SIN_HISTORIAL };
  const movs = movimientosMensuales(byClient, minDate, { ...C, cutoffStr: ds });
  const ultimo = movs[movs.length - 1];
  if (!ultimo || ultimo.key !== mes) return { valor: null, detalle: SIN_HISTORIAL };
  const m = metaClientesActivos(movs.slice(0, -1).map((x) => x.cierre));
  if (!m) return { valor: null, detalle: 'Todavía no hay meses anteriores con los que armar la meta' };
  return {
    valor: (ultimo.cierre / m.meta) * 100,
    detalle: `${fmtNum(ultimo.cierre)} clientes activos al ${ds} ÷ meta ${fmtNum(m.meta)} (promedio de los ${fmtNum(movs.length - 1)} cierres anteriores, ${fmtNum(m.baseline)}, más 10%). Activo = compró en los últimos ${C.periodoActivo} días por más de $${fmtNum(C.montoMinimo)}.`,
  };
};
