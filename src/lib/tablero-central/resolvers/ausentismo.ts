import type { Resolver } from './tipos';
import { getRrhhQuincena } from '@/lib/odoo/rrhh-quincena';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { addDaysIso, monthBounds } from '@/lib/date';

/**
 * Índice de ausentismo (%) del mes = horas de ausencia no programada / horas en las que se podía asistir × 100.
 * Reutiliza la conciliación de RRHH > Horas (getRrhhQuincena, sin los empleados "ignorados"), que ya define:
 * - Ausencia = Baja por enfermedad + Accidente + Permisos sin pagar + días hábiles sin fichada ni licencia ni feriado
 *   (estos últimos solo desde la primera fichada de cada persona en el período, y sin pasar de ayer).
 * - NO cuentan como ausencia: vacaciones, trámites, banco de horas y demás licencias aprobadas.
 * - Base (horas programadas) = jornada − feriados − vacaciones.
 * Solo lectura de Odoo.
 */
export const ausentismo: Resolver = async ({ mes }) => {
  const { start, endExclusive } = monthBounds(mes);
  const hoy = getArgentinaTodayIso();
  if (start > hoy) return { valor: null, detalle: 'El mes todavía no empezó.' };
  const finMes = addDaysIso(endExclusive, -1);
  const hasta = finMes < hoy ? finMes : hoy;
  const q = await getRrhhQuincena(start, hasta, { sinIgnorados: true });
  const { ausentismoHs, ausentismoBaseHs, empleados } = q.totales;
  if (ausentismoBaseHs <= 0) return { valor: null, detalle: 'Sin horas programadas en el mes.' };
  const valor = (ausentismoHs / ausentismoBaseHs) * 100;
  const parcial = hasta < finMes ? ` (mes en curso, medido hasta el ${hasta})` : '';
  const sinFichadas = q.fichadasTotal === 0 ? ' Sin fichadas en el período: solo cuentan las licencias cargadas.' : '';
  return {
    valor,
    detalle:
      `${ausentismoHs.toFixed(1)} h de ausencia / ${ausentismoBaseHs.toFixed(1)} h programadas, ${empleados} empleados${parcial}. ` +
      `Ausencia = enfermedad + accidente + permisos sin pagar + días sin fichar ni justificar; no cuentan vacaciones ni otras licencias; ` +
      `base = jornada − feriados − vacaciones.${sinFichadas}`,
  };
};
