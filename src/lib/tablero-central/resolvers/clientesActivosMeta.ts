import { hoyArgentina } from '@/lib/calidad-sgc-mes';
import { getMetasClientesActivos } from '@/lib/odoo/clientes-activos-metas';
import { CONTROLES_DEFAULT as C, movimientosMensuales } from '@/components/comercial/cartera-clientes-calc';
import { fmtNum } from './calculos-comercial';
import { corteDelMes, cumplimiento, inicioConHistorial, metaDelMes } from './calculos-cartera';
import { datosCartera } from './cartera-datos';
import type { Resolver } from './tipos';

const SIN_HISTORIAL = 'Todavía no hay historial de pedidos suficiente para medir clientes activos en ese mes';

/**
 * Clientes activos vs meta (%): el "objetivo principal" de Comercial > Salud de la Cartera. Clientes activos al cierre del mes (compraron en
 * los últimos 90 días por más de $1.000.000) ÷ la meta del mes cargada en el tablero de Odoo "Reunión de equipo de gestión". Usa la misma
 * función de movimientos y las mismas metas que la pestaña, así los números coinciden.
 */
export const clientesActivosMeta: Resolver = async ({ mes }) => {
  const hoy = hoyArgentina();
  if (mes > hoy.slice(0, 7)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const [{ byClient, minDate }, metas] = await Promise.all([datosCartera(), getMetasClientesActivos()]);
  const ds = corteDelMes(mes, hoy);
  if (ds < inicioConHistorial(minDate, C.umbralDormido)) return { valor: null, detalle: SIN_HISTORIAL };
  const movs = movimientosMensuales(byClient, minDate, { ...C, cutoffStr: ds });
  const ultimo = movs[movs.length - 1];
  if (!ultimo || ultimo.key !== mes) return { valor: null, detalle: SIN_HISTORIAL };
  const meta = metaDelMes(metas, mes);
  if (!meta) return { valor: null, detalle: `No hay meta de clientes activos cargada para ese mes en el tablero de Odoo, hoja ${mes.slice(0, 4)}` };
  return {
    valor: cumplimiento(ultimo.cierre, meta),
    detalle: `${fmtNum(ultimo.cierre)} clientes activos al ${ds} ÷ meta ${fmtNum(meta)} (tablero de Odoo, hoja ${mes.slice(0, 4)}, fila Cliente Activo). Activo = compró en los últimos ${C.periodoActivo} días por más de $${fmtNum(C.montoMinimo)}.`,
  };
};
