import type { Resolver } from './tipos';
import { searchReadAll } from '@/lib/odoo/client';
import { addDaysIso, monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';

/** Empleado mínimo para el cálculo (fechas ISO o null). */
export interface EmpleadoFechas {
  ingreso: string | null;
  egreso: string | null;
}

/** En nómina el día `d`: ingresó hasta ese día (sin fecha de ingreso = se asume que ya estaba) y no egresó antes. */
const enNomina = (e: EmpleadoFechas, d: string) => (!e.ingreso || e.ingreso <= d) && (!e.egreso || e.egreso >= d);

/** Bajas del mes, dotación al inicio y al fin, y el índice = bajas / dotación promedio × 100. Función pura. */
export function calcularRotacion(emps: EmpleadoFechas[], inicio: string, fin: string) {
  const bajas = emps.filter((e) => e.egreso && e.egreso >= inicio && e.egreso <= fin).length;
  const dotInicio = emps.filter((e) => enNomina(e, inicio)).length;
  const dotFin = emps.filter((e) => enNomina(e, fin)).length;
  const promedio = (dotInicio + dotFin) / 2;
  return { bajas, dotInicio, dotFin, promedio, valor: promedio > 0 ? (bajas / promedio) * 100 : null };
}

type Row = { id: number; x_studio_fecha_ingreso: string | false; departure_date: string | false };

/**
 * Índice de rotación (%) = bajas del mes / dotación promedio × 100 (total empresa). Fuente: hr.employee de Odoo (activos y
 * archivados), con `departure_date` (fecha de egreso que se carga al archivar) y `x_studio_fecha_ingreso`. Cuenta todas las
 * bajas (renuncias, despidos, fin de período de prueba, jubilaciones). Solo lectura de Odoo.
 */
export const rotacionPersonal: Resolver = async ({ mes }) => {
  const { start, endExclusive } = monthBounds(mes);
  if (start > getArgentinaTodayIso()) return { valor: null, detalle: 'El mes todavía no empezó.' };
  const rows = await searchReadAll<Row>({
    model: 'hr.employee',
    domain: [['active', 'in', [true, false]]],
    fields: ['x_studio_fecha_ingreso', 'departure_date'],
  });
  const emps: EmpleadoFechas[] = rows.map((r) => ({ ingreso: r.x_studio_fecha_ingreso || null, egreso: r.departure_date || null }));
  const hoy = getArgentinaTodayIso();
  const finMes = addDaysIso(endExclusive, -1);
  const fin = finMes < hoy ? finMes : hoy;
  const r = calcularRotacion(emps, start, fin);
  if (r.valor === null) return { valor: null, detalle: 'Sin dotación en el mes.' };
  const sinIngreso = rows.filter((x) => !x.x_studio_fecha_ingreso).length;
  return {
    valor: r.valor,
    detalle:
      `${r.bajas} bajas / dotación promedio ${r.promedio.toFixed(1)} (${r.dotInicio} al inicio, ${r.dotFin} al fin). ` +
      `Fuente: fecha de egreso de hr.employee; ${sinIngreso} legajos sin fecha de ingreso se asumen presentes.`,
  };
};
