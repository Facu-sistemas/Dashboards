import { COMPANIA_FL, TERCERIZADOS } from './rrhh-rotacion';
import { readGroup, searchRead, searchReadAll } from './client';
import { addDaysIso } from '@/lib/date';
import { getFeriadosConNombre } from './business-calendar';
import { getArgentinaTodayIso } from './oee';
import { listCarasResumen } from '@/lib/supabase/fichaje-caras';
import { getEstadosResumen } from '@/lib/supabase/rrhh-resumen-estado';
import type { EstadoResumen } from '@/lib/rrhh-resumen-estado';
import type { OdooReadGroupResult } from './types';

/**
 * `hr.leave.type` id de "Vacaciones" en la base de Frontera Living — fijo,
 * confirmado a mano contra Odoo (no hay forma estable de resolverlo por
 * nombre porque "Paid Time Off" es un tipo distinto sin usar).
 */
const VACACIONES_TYPE_ID = 5;

/**
 * A partir de qué saldo positivo se considera "acumulación alta" para
 * revisar (no es un error, pero vale la pena que RRHH lo mire) — calibrado
 * contra la distribución real: con 20 días o más quedan ~3 de 135
 * empleados, un grupo chico y accionable.
 */
const SALDO_ALTO_UMBRAL = 20;


/** Días hábiles (lun-vie, sin los feriados dados) entre dos fechas ISO, ambas inclusive. */
export function diasHabilesEntre(desdeIso: string, hastaIso: string, feriados: Record<string, string> = {}): number {
  let n = 0;
  for (let d = desdeIso; d <= hastaIso; d = addDaysIso(d, 1)) {
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6 && !(d in feriados)) n += 1;
  }
  return n;
}

export type VacacionesAnomalia = 'negativo' | 'alto' | 'ok';

export interface VacacionAsignacionRow {
  numberOfDays: number;
  dateFrom: string | null;
  dateTo: string | null;
  name: string;
}

export interface VacacionLicenciaRow {
  dateFrom: string; // "YYYY-MM-DD HH:mm:ss"
  dateTo: string;
  numberOfDays: number;
}

export interface ContratoInfo {
  wage: number;
  dateStart: string | null;
  dateEnd: string | null;
  state: string;
}

export interface EmpleadoVacacionesRow {
  id: number;
  nombre: string;
  activo: boolean;
  /** Empleado de Frontera Living S.A. (false = externos de la empresa "Presupuesto" y tercerizados). */
  esFronteraLiving: boolean;
  departamento: string | null;
  puesto: string | null;
  fechaIngreso: string | null; // ISO date
  categoriaConvenio: string | null;
  jornada: string | null;
  horasSemanales: number | null;
  enLicenciaActualmente: boolean;
  /** Fichado ahora mismo (última hr.attendance sin check_out). */
  fichado: boolean;
  /** Tiene al menos un descriptor facial cargado en Supabase (fichaje_caras). */
  tieneBiometricos: boolean;
  /** Estado en el Resumen de RRHH (se administra en RRHH > Administración). Sin fila en Supabase = 'normal'. */
  estadoResumen: EstadoResumen;

  vacacionesAsignadas: number;
  vacacionesTomadas: number;
  vacacionesSaldo: number;
  anomalia: VacacionesAnomalia;
  asignaciones: VacacionAsignacionRow[];
  licenciasTomadas: VacacionLicenciaRow[];

  bancoHorasSaldo: number;
  /** Horas cargadas en el mes calendario en curso, del día 1 a hoy. */
  horasCargadasMes: number;
  /** Horas que le corresponden en ese tramo del mes según su jornada (días hábiles transcurridos sin feriados); null sin jornada. */
  horasEsperadasMes: number | null;
  /** Horas que le corresponden en el mes entero (todos los días hábiles, sin feriados); null sin jornada. */
  horasEsperadasMesCompleto: number | null;
  horasCargadasTotal: number;

  contrato: ContratoInfo | null;
}

export interface RrhhVacacionesResult {
  generatedAt: string;
  totalEmpleados: number;
  totalAnomalias: number;
  rows: EmpleadoVacacionesRow[];
  /** Mes de referencia del cumplimiento de horas: etiqueta ('2026-11') y días hábiles transcurridos. */
  mes: { periodo: string; diasHabiles: number; diasHabilesTotal: number };
}

type EmployeeRow = {
  id: number;
  name: string;
  active: boolean;
  department_id: [number, string] | false;
  job_id: [number, string] | false;
  resource_calendar_id: [number, string] | false;
  current_leave_state: string | false;
  attendance_state: 'checked_in' | 'checked_out';
  x_studio_fecha_ingreso: string | false;
  x_studio_categora_de_convenio: [number, string] | false;
  x_studio_saldo_banco_horas: number;
  company_id: [number, string] | false;
};

type AllocationRow = {
  employee_id: [number, string] | false;
  number_of_days: number;
  date_from: string | false;
  date_to: string | false;
  name: string;
};

type LeaveRow = {
  employee_id: [number, string] | false;
  number_of_days: number;
  date_from: string;
  date_to: string;
  state: string;
};

type ContractRow = {
  employee_id: [number, string] | false;
  wage: number;
  date_start: string | false;
  date_end: string | false;
  state: string;
};

type HoursGroupRow = OdooReadGroupResult & { employee_id: [number, string] | false; worked_hours: number };

/** Una fichada más larga que esto no es una jornada (mismo umbral que la bandeja de novedades). */
const JORNADA_MAXIMA_HS = 16;

/**
 * Saldo de vacaciones como lo calcula Odoo: las asignaciones VENCIDAS (date_to ya pasó) o que todavía no empezaron no suman, y cada
 * licencia (aprobada o pedida pendiente de aprobar) descuenta primero de la asignación que vence antes y cubre esa fecha. Lo que no
 * alcanza a cubrir ninguna asignación se resta del saldo vigente (puede dar negativo). Sumar todas las asignaciones sin mirar fechas
 * mostraba, por ejemplo, 20 días cuando tenía 10 vigentes y 5 ya pedidos.
 */
export function saldoVigente(allocs: AllocationRow[], leaves: LeaveRow[], hoy: string): { asignado: number; saldo: number } {
  const piezas = allocs
    .map((a) => ({ desde: a.date_from ? a.date_from.slice(0, 10) : '0000-00-00', hasta: a.date_to ? a.date_to.slice(0, 10) : '9999-99-99', resto: a.number_of_days, total: a.number_of_days }))
    .sort((a, b) => a.hasta.localeCompare(b.hasta) || a.desde.localeCompare(b.desde));
  let sinCubrir = 0;
  for (const l of [...leaves].sort((a, b) => a.date_from.localeCompare(b.date_from))) {
    const dia = l.date_from.slice(0, 10);
    let falta = l.number_of_days;
    for (const p of piezas) {
      if (falta <= 0) break;
      if (p.desde > dia || p.hasta < dia || p.resto <= 0) continue;
      const usa = Math.min(p.resto, falta);
      p.resto -= usa;
      falta -= usa;
    }
    sinCubrir += Math.max(0, falta);
  }
  const vigentes = piezas.filter((p) => p.desde <= hoy && p.hasta >= hoy);
  const asignado = vigentes.reduce((s, p) => s + p.total, 0);
  const saldo = vigentes.reduce((s, p) => s + p.resto, 0) - sinCubrir;
  return { asignado: Math.round(asignado * 100) / 100, saldo: Math.round(saldo * 100) / 100 };
}

function anomaliaDe(saldo: number): VacacionesAnomalia {
  if (saldo < 0) return 'negativo';
  if (saldo >= SALDO_ALTO_UMBRAL) return 'alto';
  return 'ok';
}

async function getHorasPorSemana(): Promise<Map<number, number>> {
  const calendars = await searchRead<{ id: number; hours_per_week: number }>({
    model: 'resource.calendar',
    fields: ['hours_per_week'],
  });
  return new Map(calendars.map((c) => [c.id, c.hours_per_week]));
}

function sumByEmployee<T extends { employee_id: [number, string] | false }>(
  rows: T[],
  value: (r: T) => number
): Map<number, number> {
  const map = new Map<number, number>();
  for (const r of rows) {
    if (!r.employee_id) continue;
    const id = r.employee_id[0];
    map.set(id, (map.get(id) ?? 0) + value(r));
  }
  return map;
}

function groupByEmployee<T extends { employee_id: [number, string] | false }>(rows: T[]): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const r of rows) {
    if (!r.employee_id) continue;
    const id = r.employee_id[0];
    const list = map.get(id) ?? [];
    list.push(r);
    map.set(id, list);
  }
  return map;
}

/**
 * Quiénes no tienen que venir hoy: licencias aprobadas (vacaciones, enfermedad, etc.) que incluyen el día de hoy
 * (hora Argentina, UTC-3) más los empleados marcados como «Ignorar» en RRHH (dueños, etc.).
 * Devuelve empleadoId → motivo.
 */
export async function getAusentesHoy(): Promise<Record<number, string>> {
  const today = getArgentinaTodayIso();
  const manana = addDaysIso(today, 1);
  const [leaves, estados] = await Promise.all([
    searchReadAll<{ employee_id: [number, string] | false; holiday_status_id: [number, string] | false }>({
      model: 'hr.leave',
      domain: [
        ['state', '=', 'validate'],
        ['date_from', '<=', `${manana} 02:59:59`],
        ['date_to', '>=', `${today} 03:00:00`],
      ],
      fields: ['employee_id', 'holiday_status_id'],
    }),
    getEstadosResumen(),
  ]);
  const out: Record<number, string> = {};
  for (const [id, estado] of estados) if (estado === 'ignorar') out[id] = 'Ignorado en RRHH';
  for (const l of leaves) if (l.employee_id) out[l.employee_id[0]] = l.holiday_status_id ? l.holiday_status_id[1] : 'Licencia';
  return out;
}

/**
 * Vacaciones de todos los empleados activos: saldo (asignado - tomado,
 * calculado a mano en vez de confiar en `remaining_leaves` porque ese
 * campo mezcla Vacaciones con Días compensatorios y Banco de horas), más
 * el resumen de contrato/jornada/horas cargadas que pidió RRHH para cada
 * ficha. Todo en un solo request server-side, dataset chico (~135
 * empleados), sin paginado del lado del cliente.
 */
export async function getRrhhVacaciones(): Promise<RrhhVacacionesResult> {
  const today = getArgentinaTodayIso();
  const desdeHoras = `${today.slice(0, 8)}01`;
  // Hasta ayer: hoy todavía puede estar trabajando, así que no se le exige ni se le cuenta (mismo criterio que la bandeja de novedades).
  const feriadosMes = await getFeriadosConNombre();
  const diasHabilesMes = diasHabilesEntre(desdeHoras, addDaysIso(today, -1), feriadosMes);
  // Mes completo: hasta el último día del mes (para mostrar el avance sobre el total).
  const finDeMes = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const diasHabilesMesCompleto = diasHabilesEntre(desdeHoras, finDeMes, feriadosMes);

  const [employees, allocations, leaves, contracts, hoursByEmployee30d, hoursByEmployeeTotal, hoursPerWeekByCalendar, caras, estadosResumen] =
    await Promise.all([
      searchReadAll<EmployeeRow>({
        model: 'hr.employee',
        domain: [['active', '=', true]],
        fields: [
          'name',
          'active',
          'department_id',
          'job_id',
          'resource_calendar_id',
          'current_leave_state',
          'attendance_state',
          'x_studio_fecha_ingreso',
          'x_studio_categora_de_convenio',
          'x_studio_saldo_banco_horas',
          'company_id',
        ],
        order: 'name asc',
      }),
      searchReadAll<AllocationRow>({
        model: 'hr.leave.allocation',
        domain: [
          ['holiday_status_id', '=', VACACIONES_TYPE_ID],
          ['state', '=', 'validate'],
        ],
        fields: ['employee_id', 'number_of_days', 'date_from', 'date_to', 'name'],
      }),
      searchReadAll<LeaveRow>({
        model: 'hr.leave',
        domain: [
          ['holiday_status_id', '=', VACACIONES_TYPE_ID],
          ['state', 'in', ['confirm', 'validate1', 'validate']],
        ],
        fields: ['employee_id', 'number_of_days', 'date_from', 'date_to', 'state'],
        order: 'date_from desc',
      }),
      searchReadAll<ContractRow>({
        model: 'hr.contract',
        fields: ['employee_id', 'wage', 'date_start', 'date_end', 'state'],
      }),
      // Horas FICHADAS (hr.attendance cerradas) del 1 del mes hasta ayer. Las fichadas de más de 16 hs son una salida olvidada
      // (la cerró la fichada del día siguiente) y no son horas reales: no suman. El día local arranca a las 03:00 UTC.
      readGroup({
        model: 'hr.attendance',
        domain: [
          ['check_in', '>=', `${desdeHoras} 03:00:00`],
          ['check_in', '<', `${today} 03:00:00`],
          ['worked_hours', '<=', JORNADA_MAXIMA_HS],
        ],
        fields: ['worked_hours'],
        groupBy: ['employee_id'],
      }) as Promise<HoursGroupRow[]>,
      readGroup({
        model: 'hr.attendance',
        domain: [
          ['check_in', '<', `${today} 03:00:00`],
          ['worked_hours', '<=', JORNADA_MAXIMA_HS],
        ],
        fields: ['worked_hours'],
        groupBy: ['employee_id'],
      }) as Promise<HoursGroupRow[]>,
      getHorasPorSemana(),
      listCarasResumen(),
      getEstadosResumen(),
    ]);

  const biometricosIds = new Set(caras.map((c) => c.empleadoId));
  const asignacionesMap = groupByEmployee(allocations);
  const todasLicenciasMap = groupByEmployee(leaves);
  // En el detalle solo se listan las aprobadas; las pendientes sí descuentan del saldo.
  const licenciasMap = groupByEmployee(leaves.filter((l) => l.state === 'validate'));
  const contratoMap = new Map(
    contracts.filter((c): c is ContractRow & { employee_id: [number, string] } => Boolean(c.employee_id)).map((c) => [c.employee_id[0], c])
  );
  const horasMesMap = sumByEmployee(hoursByEmployee30d, (g) => g.worked_hours);
  const horasTotalMap = sumByEmployee(hoursByEmployeeTotal, (g) => g.worked_hours);

  const rows: EmpleadoVacacionesRow[] = employees.map((e) => {
    const { asignado, saldo } = saldoVigente(asignacionesMap.get(e.id) ?? [], todasLicenciasMap.get(e.id) ?? [], today);
    const tomado = Math.round((asignado - saldo) * 100) / 100;
    const contrato = contratoMap.get(e.id);

    return {
      id: e.id,
      nombre: e.name,
      activo: e.active,
      esFronteraLiving: e.company_id ? e.company_id[0] === COMPANIA_FL && !TERCERIZADOS.has(e.id) : false,
      departamento: e.department_id ? e.department_id[1] : null,
      puesto: e.job_id ? e.job_id[1] : null,
      fechaIngreso: e.x_studio_fecha_ingreso || null,
      categoriaConvenio: e.x_studio_categora_de_convenio ? e.x_studio_categora_de_convenio[1] : null,
      jornada: e.resource_calendar_id ? e.resource_calendar_id[1] : null,
      horasSemanales: e.resource_calendar_id ? hoursPerWeekByCalendar.get(e.resource_calendar_id[0]) ?? null : null,
      enLicenciaActualmente: Boolean(e.current_leave_state),
      fichado: e.attendance_state === 'checked_in',
      tieneBiometricos: biometricosIds.has(e.id),
      estadoResumen: estadosResumen.get(e.id) ?? 'normal',

      vacacionesAsignadas: asignado,
      vacacionesTomadas: tomado,
      vacacionesSaldo: saldo,
      anomalia: anomaliaDe(saldo),
      asignaciones: (asignacionesMap.get(e.id) ?? [])
        .map((a) => ({ numberOfDays: a.number_of_days, dateFrom: a.date_from || null, dateTo: a.date_to || null, name: a.name }))
        .sort((a, b) => (b.dateFrom ?? '').localeCompare(a.dateFrom ?? '')),
      licenciasTomadas: (licenciasMap.get(e.id) ?? [])
        .map((l) => ({ dateFrom: l.date_from, dateTo: l.date_to, numberOfDays: l.number_of_days }))
        .sort((a, b) => b.dateFrom.localeCompare(a.dateFrom)),

      bancoHorasSaldo: Math.round((e.x_studio_saldo_banco_horas ?? 0) * 100) / 100,
      horasCargadasMes: Math.round((horasMesMap.get(e.id) ?? 0) * 100) / 100,
      horasEsperadasMes: e.resource_calendar_id && hoursPerWeekByCalendar.get(e.resource_calendar_id[0])
        ? Math.round(((hoursPerWeekByCalendar.get(e.resource_calendar_id[0])! / 5) * diasHabilesMes) * 10) / 10
        : null,
      horasEsperadasMesCompleto: e.resource_calendar_id && hoursPerWeekByCalendar.get(e.resource_calendar_id[0])
        ? Math.round(((hoursPerWeekByCalendar.get(e.resource_calendar_id[0])! / 5) * diasHabilesMesCompleto) * 10) / 10
        : null,
      horasCargadasTotal: Math.round((horasTotalMap.get(e.id) ?? 0) * 100) / 100,

      contrato: contrato
        ? { wage: contrato.wage, dateStart: contrato.date_start || null, dateEnd: contrato.date_end || null, state: contrato.state }
        : null,
    };
  });

  rows.sort((a, b) => a.vacacionesSaldo - b.vacacionesSaldo);

  return {
    generatedAt: today,
    totalEmpleados: rows.length,
    totalAnomalias: rows.filter((r) => r.anomalia !== 'ok').length,
    rows,
    mes: { periodo: today.slice(0, 7), diasHabiles: diasHabilesMes, diasHabilesTotal: diasHabilesMesCompleto },
  };
}
