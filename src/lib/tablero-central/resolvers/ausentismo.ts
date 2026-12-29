import type { Resolver } from './tipos';
import { getRrhhAusentismo } from '@/lib/odoo/rrhh-ausentismo';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { addDaysIso, monthBounds } from '@/lib/date';
import { INICIO_DATOS_CONFIABLES, resumirAusentismo } from '@/lib/rrhh-ausentismo';

const fecha = (iso: string) => iso.split('-').reverse().join('/');
const n1 = (v: number) => v.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Índice de ausentismo (%) del mes: el mismo cálculo que la tarjeta «Mes» de RRHH > Ausentismo (y la del Resumen), para que los números
 * coincidan siempre. Las reglas están en `lib/rrhh-ausentismo.ts`. Solo lectura de Odoo.
 */
export const ausentismo: Resolver = async ({ mes }) => {
  const { start, endExclusive } = monthBounds(mes);
  const finMes = addDaysIso(endExclusive, -1);
  if (start > getArgentinaTodayIso()) return { valor: null, detalle: 'El mes todavía no empezó.' };
  if (finMes < INICIO_DATOS_CONFIABLES) return { valor: null, detalle: `No se mide antes del ${fecha(INICIO_DATOS_CONFIABLES)}: el fichaje estaba en prueba.` };
  const d = await getRrhhAusentismo(start, finMes);
  const r = resumirAusentismo(d.base, d.eventos, start, finMes);
  if (r.ausentismo === null) return { valor: null, detalle: 'Sin horas para medir: todavía no cerró ningún día hábil del mes.' };
  const parcial = d.desde > start || d.hasta < finMes ? `, medido del ${fecha(d.desde)} al ${fecha(d.hasta)}` : '';
  return {
    valor: r.ausentismo * 100,
    detalle:
      `${n1(r.ausentesHs)} h ausentes / ${n1(r.baseHs)} h disponibles (días hábiles sin feriados × 8,30 h × ${d.empleadosEvaluados} empleados)${parcial}. ` +
      'Cuenta enfermedad, accidente, maternidad, permisos sin goce, días sin fichar, llegadas tarde y salidas anticipadas; no cuenta vacaciones, banco de horas ni trámites. ' +
      'Mismo cálculo que RRHH > Ausentismo.',
  };
};
