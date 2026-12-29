import type { Resolver } from './tipos';
import { getRrhhRotacion } from '@/lib/odoo/rrhh-rotacion';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';

const FUENTE = {
  rrhh: 'dato fijo de RRHH',
  odoo: 'altas y bajas de empleados de Frontera Living en Odoo',
} as const;

/** Índice de rotación (%) del mes: el mismo cálculo de RRHH > Rotación, para que los dos números coincidan siempre. Solo lectura de Odoo. */
export const rotacionPersonal: Resolver = async ({ mes }) => {
  if (mes > getArgentinaTodayIso().slice(0, 7)) return { valor: null, detalle: 'El mes todavía no empezó.' };
  const { serie } = await getRrhhRotacion(Number(mes.slice(0, 4)));
  const m = serie[Number(mes.slice(5, 7)) - 1];
  if (!m) return { valor: null, detalle: 'Sin datos de dotación en el mes.' };
  return {
    valor: m.indice,
    detalle: `${m.bajasIndice} bajas (sin jubilaciones ni pases a efectivo) / dotación promedio ${m.promedio.toFixed(1).replace('.', ',')} (${m.dotInicio} al inicio, ${m.dotFin} al final). Fuente: ${FUENTE[m.fuente]}.`,
  };
};
