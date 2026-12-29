import { searchReadAll } from './client';
import { EMPLEADOS_ACTIVOS_FL } from './rrhh-empleados';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { ApiValidationError } from '@/lib/api-helpers';
import { getEstadosResumen } from '@/lib/supabase/rrhh-resumen-estado';
import { extraRedondeadaHs } from '@/lib/rrhh-horas-extra';
import { evaluarDia, type LicenciaParcialDia } from '@/lib/rrhh-jornada';

/** `hr.leave.type` id de "Banco de horas" — fijo, mismo criterio que VACACIONES_TYPE_ID en rrhh-vacaciones.ts. */
export const BANCO_HORAS_TYPE_ID = 6;

/**
 * Horas que computa RRHH por día trabajado, igual para todos: se ficha de 6:00 a 14:18 (8,30 hs) pero se computa
 * hasta las 14:48 (8,80 hs) porque la media hora de descanso se paga. La liquidación está armada sobre 8,80 hs/día
 * (96,80 hs en una quincena de 11 días hábiles), por eso no se usa la jornada del calendario de Odoo (8,3).
 */
export const HORAS_DIA = 8.8;

/**
 * Tipo de ausencia de Odoo con el que RRHH aprueba las horas extra a pagar (por horas, sin saldo). No es tiempo libre: no
 * cubre la jornada, no cuenta como tiempo personal y resuelve la novedad de horas extra de ese día.
 */
export const TIPO_HORAS_EXTRA = 'Horas extra';

/** Diferencia que se tolera antes de marcar un descuadre (Odoo guarda horas con decimales largos). */
const TOLERANCIA_HS = 0.1;

const MAX_DIAS_RANGO = 93;

/** Argentina no tiene horario de verano: los datetime de Odoo (UTC) están 3 horas adelantados. */
export const OFFSET_ARG_MS = 3 * 60 * 60 * 1000;

/** Ausencias no programadas: lo que cuenta como ausentismo (las vacaciones, trámites, banco de horas y demás permisos no). */
const TIPOS_AUSENTISMO = ['Baja por enfermedad', 'Accidente', 'Permisos sin pagar'];

export type QuincenaAlertaTipo = 'banco-descuadre' | 'superpuestas' | 'exceso' | 'pendiente' | 'banco-negativo' | 'dias-licencia' | 'fichada-en-licencia';
export type QuincenaAlertaNivel = 'error' | 'aviso';

export interface QuincenaAlerta {
  tipo: QuincenaAlertaTipo;
  nivel: QuincenaAlertaNivel;
  detalle: string;
}

export interface QuincenaLicenciaRow {
  id: number;
  tipo: string;
  estado: 'confirm' | 'validate1' | 'validate';
  desde: string; // ISO date
  hasta: string; // ISO date
  /** Horas de la licencia completa, según Odoo. */
  horasLicencia: number;
  /** Horas de esa licencia que caen dentro de la quincena (las que cuentan en esta pantalla). */
  horasEnQuincena: number;
  /**
   * Días hábiles (sin feriados) de la licencia que caen en la quincena, siempre enteros. null: licencia por horas o de
   * medio día, que no se cuenta en días.
   */
  diasEnQuincena: number | null;
}

export interface QuincenaTipoHoras {
  tipo: string;
  horas: number;
}

export interface QuincenaEmpleadoRow {
  id: number;
  nombre: string;
  /** Número de legajo (credencial de Odoo, ej. "01/0602"). */
  legajo: string | null;
  cuil: string | null;
  convenio: string | null;
  centroCosto: string | null;
  supervisor: string | null;
  departamento: string | null;
  horasPorDia: number;
  diasHabiles: number;
  horasEsperadas: number;
  feriadosHs: number;
  tiempoPersonalHs: number;
  porTipo: QuincenaTipoHoras[];
  horasATrabajar: number;
  /** Horas fichadas, sin las de los días cubiertos por una licencia de día completo aprobada (ver `fichadasEnLicenciaHs`). */
  fichadasHs: number;
  /**
   * Horas fichadas en días que tienen una licencia de día completo aprobada (ej. vacaciones cambiadas por banco: vino a
   * trabajar pero el día se paga como vacaciones). No cuentan como trabajadas; quedan en Odoo y se informan aparte.
   */
  fichadasEnLicenciaHs: number;
  /** Días hábiles con al menos una fichada (sin los cubiertos por una licencia de día completo). */
  diasTrabajados: number;
  /**
   * Horas extra según las fichadas (base): por día hábil sin feriado, lo que pasa de la jornada fichada con la misma regla que la
   * bandeja de Novedades. No cuenta los días con licencias ni los que ya tienen horas acreditadas al banco. Fines de semana no.
   */
  extrasBaseHs: number;
  /** Horas extra a pagar: ausencias tipo "Horas extra" aprobadas en Odoo dentro del período. */
  extrasAprobadasHs: number;
  /** Llegadas tarde de la quincena (desde las 6:00, sin tolerancia), sin lo que cubre una licencia parcial justificada. Columna F. */
  tardanzaHs: number;
  /** Parte de las llegadas tarde que no tiene un permiso sin goce cargado en Odoo: se descuenta de las normales en la Planilla. */
  tardanzaSinCargarHs: number;
  /** Días con jornada incompleta (licencia parcial que no sea banco, o permiso intermedio sin goce), con el motivo. */
  diasIncompletos: string[];
  /** Días en que se fue antes de las 14:18 (más de 2 min) sin licencia: el presentismo queda a revisión de RRHH. */
  diasSalidaTemprano: string[];
  /** Días hábiles (sin feriados) con licencia de día completo aprobada, por tipo: para el presentismo. */
  diasLicenciaCompleta: Record<string, number>;
  /** Feriados que caen dentro de una licencia de día completo: se pagan como día de la licencia, no como feriado. */
  feriadosEnLicenciaHs: number;
  /** Esos feriados con su fecha y el tipo de licencia que los contiene: para el listado "Feriado = 0" de la Planilla (INFOCOR paga el feriado parejo). */
  feriadosEnLicencia: { fecha: string; tipo: string }[];
  /** Días sin fichada, sin feriado y sin licencia aprobada × 8,80 (RRHH lo revisa antes de liquidar). */
  injustificadasHs: number;
  /** Horas de ausencia no programada: enfermedad, accidente, permisos sin pagar y días sin fichada ni justificación (estos últimos solo desde la primera fichada de la persona en el período). */
  ausentismoHs: number;
  /** Horas en las que se podía asistir: jornada − feriados − vacaciones. Es el denominador del ausentismo. */
  ausentismoBaseHs: number;
  bancoSaldo: number;
  bancoAcreditado: number;
  bancoUsado: number;
  pendientesHs: number;
  licencias: QuincenaLicenciaRow[];
  alertas: QuincenaAlerta[];
}

export interface RrhhQuincenaResult {
  generatedAt: string;
  desde: string;
  hasta: string;
  /** Días de lunes a viernes del rango, sin descontar feriados. */
  diasHabiles: number;
  feriados: string[];
  /** Cantidad de marcas de hr.attendance en el rango (hoy son pocas: el fichaje es nuevo). */
  fichadasTotal: number;
  totales: {
    empleados: number;
    horasEsperadas: number;
    feriadosHs: number;
    tiempoPersonalHs: number;
    horasATrabajar: number;
    ausentismoHs: number;
    ausentismoBaseHs: number;
    bancoUsado: number;
    bancoAcreditado: number;
    conAlertas: number;
    conErrores: number;
  };
  porTipo: (QuincenaTipoHoras & { empleados: number })[];
  rows: QuincenaEmpleadoRow[];
}

type M2o = [number, string] | false;

type EmployeeRow = {
  id: number;
  name: string;
  department_id: M2o;
  resource_calendar_id: M2o;
  barcode: string | false;
  identification_id: string | false;
  parent_id: M2o;
  x_studio_centro_de_costo: M2o;
  x_studio_categora_de_convenio: M2o;
  x_studio_fecha_ingreso: string | false;
  x_studio_saldo_banco_horas: number;
};

type GlobalLeaveRow = { calendar_id: M2o; date_from: string; date_to: string };

type LeaveRow = {
  id: number;
  employee_id: M2o;
  holiday_status_id: M2o;
  request_date_from: string;
  request_date_to: string;
  number_of_hours_display: number;
  number_of_days: number;
  request_unit_hours: boolean;
  state: 'confirm' | 'validate1' | 'validate';
};

type HoursRow = { employee_id: M2o; number_of_hours_display: number; date_from?: string | false };

type AttendanceRow = { employee_id: M2o; worked_hours: number; check_in: string; check_out: string | false };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function esFinDeSemana(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return dow === 0 || dow === 6;
}

/** Días de lunes a viernes entre dos fechas ISO (inclusive) que no están en `excluir`. */
function contarDiasHabiles(desde: string, hasta: string, excluir?: Set<string>): number {
  let count = 0;
  for (let d = desde; d <= hasta; d = addDaysIso(d, 1)) {
    if (!esFinDeSemana(d) && !excluir?.has(d)) count += 1;
  }
  return count;
}

/** Datetime de Odoo (UTC, "YYYY-MM-DD HH:mm:ss") -> fecha ISO en hora argentina. */
export function fechaArgentina(utc: string): string {
  const ms = Date.parse(`${utc.replace(' ', 'T')}Z`) - OFFSET_ARG_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function validarRango(desde: string, hasta: string) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(desde) || !iso.test(hasta)) throw new ApiValidationError('Fechas inválidas (usar YYYY-MM-DD)');
  if (hasta < desde) throw new ApiValidationError('La fecha "hasta" es anterior a "desde"');
  if (addDaysIso(desde, MAX_DIAS_RANGO) < hasta) throw new ApiValidationError(`El rango no puede superar ${MAX_DIAS_RANGO} días`);
}

function sumar(map: Map<number, number>, id: number, v: number) {
  map.set(id, (map.get(id) ?? 0) + v);
}

/**
 * Conciliación de una quincena (o cualquier rango corto): por empleado, las horas
 * que le corresponden por jornada, los feriados del calendario de la empresa, el
 * tiempo personal (licencias aprobadas en Odoo, recortadas a la quincena) y el
 * movimiento del banco de horas, con las alertas de lo que no cierra.
 *
 * El tiempo personal se calcula desde `hr.leave` y no desde la hoja de horas
 * (`account.analytic.line`): Odoo no genera hoja de horas para Vacaciones ni para
 * las licencias por hora, así que ahí faltarían licencias reales.
 */
export async function getRrhhQuincena(desde: string, hasta: string, opciones?: { sinIgnorados?: boolean }): Promise<RrhhQuincenaResult> {
  validarRango(desde, hasta);
  // "Ignorar" en RRHH > Administración: la pestaña Horas no los muestra (la Planilla los trata aparte, por eso es opcional).
  const estadosAdmin = opciones?.sinIgnorados ? await getEstadosResumen() : null;

  const [employees, leaves, bancoAsignaciones, bancoLicencias, attendance] = await Promise.all([
    searchReadAll<EmployeeRow>({
      model: 'hr.employee',
      domain: EMPLEADOS_ACTIVOS_FL,
      fields: [
        'name',
        'department_id',
        'resource_calendar_id',
        'barcode',
        'identification_id',
        'parent_id',
        'x_studio_centro_de_costo',
        'x_studio_categora_de_convenio',
        'x_studio_fecha_ingreso',
        'x_studio_saldo_banco_horas',
      ],
      order: 'name asc',
    }),
    searchReadAll<LeaveRow>({
      model: 'hr.leave',
      domain: [
        ['state', 'in', ['confirm', 'validate1', 'validate']],
        ['request_date_from', '<=', hasta],
        ['request_date_to', '>=', desde],
      ],
      fields: [
        'employee_id',
        'holiday_status_id',
        'request_date_from',
        'request_date_to',
        'number_of_hours_display',
        'number_of_days',
        'request_unit_hours',
        'state',
      ],
      order: 'request_date_from asc',
    }),
    searchReadAll<HoursRow>({
      model: 'hr.leave.allocation',
      domain: [
        ['holiday_status_id', '=', BANCO_HORAS_TYPE_ID],
        ['state', '=', 'validate'],
      ],
      fields: ['employee_id', 'number_of_hours_display', 'date_from'],
    }),
    searchReadAll<HoursRow>({
      model: 'hr.leave',
      domain: [
        ['holiday_status_id', '=', BANCO_HORAS_TYPE_ID],
        ['state', '=', 'validate'],
      ],
      fields: ['employee_id', 'number_of_hours_display'],
    }),
    searchReadAll<AttendanceRow>({
      model: 'hr.attendance',
      // Los check_in vienen en UTC y Argentina es UTC-3: el día local arranca a las 03:00 UTC.
      domain: [
        ['check_in', '>=', `${desde} 03:00:00`],
        ['check_in', '<', `${addDaysIso(hasta, 1)} 03:00:00`],
      ],
      fields: ['employee_id', 'worked_hours', 'check_in', 'check_out'],
    }),
  ]);

  // Feriados por calendario: una licencia que cruza la quincena se recorta con ellos, por eso se piden desde el inicio de la licencia más vieja.
  const inicioFeriados = leaves.reduce((min, l) => (l.request_date_from < min ? l.request_date_from : min), desde);
  const finFeriados = leaves.reduce((max, l) => (l.request_date_to > max ? l.request_date_to : max), hasta);
  const globalLeaves = await searchReadAll<GlobalLeaveRow>({
    model: 'resource.calendar.leaves',
    domain: [
      ['resource_id', '=', false],
      ['date_from', '<=', `${addDaysIso(finFeriados, 1)} 23:59:59`],
      ['date_to', '>=', `${inicioFeriados} 00:00:00`],
    ],
    fields: ['calendar_id', 'date_from', 'date_to'],
  });
  const feriadosPorCalendario = new Map<number, Set<string>>();
  for (const g of globalLeaves) {
    if (!g.calendar_id) continue;
    const dias = feriadosPorCalendario.get(g.calendar_id[0]) ?? new Set<string>();
    for (let d = fechaArgentina(g.date_from); d <= fechaArgentina(g.date_to); d = addDaysIso(d, 1)) dias.add(d);
    feriadosPorCalendario.set(g.calendar_id[0], dias);
  }

  const diasHabilesRango = contarDiasHabiles(desde, hasta);

  const asignadoTotal = new Map<number, number>();
  const bancoAcreditado = new Map<number, number>();
  /** "empleado|día" con horas acreditadas al banco: esas horas extra ya se compensaron, no se pagan. */
  const acreditadoDia = new Set<string>();
  for (const a of bancoAsignaciones) {
    if (!a.employee_id) continue;
    sumar(asignadoTotal, a.employee_id[0], a.number_of_hours_display);
    const fecha = a.date_from ? a.date_from.slice(0, 10) : '';
    if (fecha >= desde && fecha <= hasta) {
      sumar(bancoAcreditado, a.employee_id[0], a.number_of_hours_display);
      acreditadoDia.add(`${a.employee_id[0]}|${fecha}`);
    }
  }
  const tomadoTotal = new Map<number, number>();
  for (const l of bancoLicencias) if (l.employee_id) sumar(tomadoTotal, l.employee_id[0], l.number_of_hours_display);

  // Horas fichadas por empleado y por día (hora argentina), con la última salida: hacen falta por día para separar las de días con
  // licencia completa y para las horas extra (que se cuentan desde el cierre del turno, ver rrhh-horas-extra.ts).
  const fichadasPorDia = new Map<number, Map<string, number>>();
  const ultimaSalidaPorDia = new Map<string, string>();
  const primeraEntradaPorDia = new Map<string, string>();
  // Rebote del kiosco: una entrada a segundos de una salida del mismo empleado (quedó abierta hasta el día siguiente): no es jornada.
  const salidasPorEmpleado = new Map<number, number[]>();
  for (const a of attendance) {
    if (!a.employee_id || !a.check_out) continue;
    const l = salidasPorEmpleado.get(a.employee_id[0]) ?? [];
    l.push(Date.parse(`${a.check_out.replace(' ', 'T')}Z`));
    salidasPorEmpleado.set(a.employee_id[0], l);
  }
  for (const a of attendance) {
    if (!a.employee_id) continue;
    const entradaMs = Date.parse(`${a.check_in.replace(' ', 'T')}Z`);
    if ((salidasPorEmpleado.get(a.employee_id[0]) ?? []).some((s) => entradaMs - s >= 0 && entradaMs - s <= 3 * 60 * 1000)) continue;
    const dia = fechaArgentina(a.check_in);
    const porDia = fichadasPorDia.get(a.employee_id[0]) ?? new Map<string, number>();
    porDia.set(dia, (porDia.get(dia) ?? 0) + a.worked_hours);
    fichadasPorDia.set(a.employee_id[0], porDia);
    const k = `${a.employee_id[0]}|${dia}`;
    if (a.check_out && (ultimaSalidaPorDia.get(k) ?? '') < a.check_out) ultimaSalidaPorDia.set(k, a.check_out);
    if (!primeraEntradaPorDia.has(k) || primeraEntradaPorDia.get(k)! > a.check_in) primeraEntradaPorDia.set(k, a.check_in);
  }

  const licenciasPorEmpleado = new Map<number, LeaveRow[]>();
  for (const l of leaves) {
    if (!l.employee_id) continue;
    const list = licenciasPorEmpleado.get(l.employee_id[0]) ?? [];
    list.push(l);
    licenciasPorEmpleado.set(l.employee_id[0], list);
  }

  const feriadosEnRango = new Set<string>();

  const empleadosVisibles = estadosAdmin ? employees.filter((e) => estadosAdmin.get(e.id) !== 'ignorar') : employees;
  const rows: QuincenaEmpleadoRow[] = empleadosVisibles.map((e) => {
    const calendarId = e.resource_calendar_id ? e.resource_calendar_id[0] : null;
    const horasPorDia = HORAS_DIA;
    const feriados = (calendarId !== null ? feriadosPorCalendario.get(calendarId) : undefined) ?? new Set<string>();
    const ingreso = e.x_studio_fecha_ingreso || null;
    const inicio = ingreso && ingreso > desde ? ingreso : desde;

    const diasHabiles = inicio > hasta ? 0 : contarDiasHabiles(inicio, hasta);
    const diasFeriado = inicio > hasta ? 0 : contarDiasHabiles(inicio, hasta) - contarDiasHabiles(inicio, hasta, feriados);
    for (let d = desde; d <= hasta; d = addDaysIso(d, 1)) if (feriados.has(d) && !esFinDeSemana(d)) feriadosEnRango.add(d);
    const horasEsperadas = diasHabiles * horasPorDia;
    const feriadosBrutoHs = diasFeriado * horasPorDia;

    const tipoHoras = new Map<string, number>();
    const diasMalContados: string[] = [];
    const licencias: QuincenaLicenciaRow[] = (licenciasPorEmpleado.get(e.id) ?? []).map((l) => {
      // Criterio de RRHH (30/11): el feriado que cae dentro de una licencia se paga como día de esa licencia, igual que lo cuenta Odoo.
      const totalDias = contarDiasHabiles(l.request_date_from, l.request_date_to);
      const enRangoDesde = l.request_date_from > desde ? l.request_date_from : desde;
      const enRangoHasta = l.request_date_to < hasta ? l.request_date_to : hasta;
      const diasEnRango = enRangoDesde > enRangoHasta ? 0 : contarDiasHabiles(enRangoDesde, enRangoHasta);
      const contenida = l.request_date_from >= desde && l.request_date_to <= hasta;
      const tipo = l.holiday_status_id ? l.holiday_status_id[1] : 'Sin tipo';
      // Licencias de días completos: se cuentan los días hábiles del calendario (feriados incluidos) que caen en la quincena, × 8,80 hs.
      // Antes se prorrateaban los días de Odoo, y cuando Odoo contaba distinto que el calendario (ej. 10 días donde hay 9 hábiles,
      // por un feriado que la licencia no descontó) daban horas con decimales (9,78, 96,38…). Si Odoo cuenta distinto, se avisa.
      const diasCompletos = !l.request_unit_hours && Math.abs(l.number_of_days - Math.round(l.number_of_days)) < 0.01 && l.number_of_days >= 1;
      let total: number;
      let horasEnQuincena: number;
      let diasEnQuincena: number | null = null;
      if (diasCompletos) {
        total = totalDias * HORAS_DIA;
        diasEnQuincena = diasEnRango;
        horasEnQuincena = diasEnRango * HORAS_DIA;
        if (Math.round(l.number_of_days) !== totalDias) {
          diasMalContados.push(
            `${tipo} del ${l.request_date_from} al ${l.request_date_to}: Odoo cuenta ${Math.round(l.number_of_days)} días y el calendario tiene ${totalDias} días hábiles con feriados (se tomaron ${totalDias})`
          );
        }
      } else {
        // Por hora o medio día: las horas de Odoo tal cual (las de medio día valen 8,80 × fracción), prorrateadas si cruzan la quincena.
        total = l.request_unit_hours ? l.number_of_hours_display : l.number_of_days * HORAS_DIA;
        horasEnQuincena = contenida ? total : totalDias > 0 ? (total * diasEnRango) / totalDias : 0;
      }
      if (l.state === 'validate') tipoHoras.set(tipo, (tipoHoras.get(tipo) ?? 0) + horasEnQuincena);
      return {
        id: l.id,
        tipo,
        estado: l.state,
        desde: l.request_date_from,
        hasta: l.request_date_to,
        horasLicencia: round2(total),
        horasEnQuincena: round2(horasEnQuincena),
        diasEnQuincena,
      };
    });

    // Fichadas: las de días hábiles cubiertos por una licencia de día completo aprobada no cuentan como trabajadas.
    const diasConLicenciaCompleta = new Map<string, string>();
    for (const l of licenciasPorEmpleado.get(e.id) ?? []) {
      if (l.state !== 'validate' || l.request_unit_hours || l.number_of_days < 1) continue;
      const tipo = l.holiday_status_id ? l.holiday_status_id[1] : 'Sin tipo';
      for (let d = l.request_date_from > desde ? l.request_date_from : desde; d <= l.request_date_to && d <= hasta; d = addDaysIso(d, 1)) {
        if (!esFinDeSemana(d)) diasConLicenciaCompleta.set(d, tipo);
      }
    }
    let diasFeriadoEnLicencia = 0;
    const feriadosEnLicencia: { fecha: string; tipo: string }[] = [];
    const diasLicenciaCompleta: Record<string, number> = {};
    for (const [d, tipo] of diasConLicenciaCompleta) {
      if (d < inicio || d > hasta) continue;
      if (feriados.has(d)) {
        diasFeriadoEnLicencia += 1;
        feriadosEnLicencia.push({ fecha: d, tipo });
      }
      else diasLicenciaCompleta[tipo] = (diasLicenciaCompleta[tipo] ?? 0) + 1;
    }
    const feriadosEnLicenciaHs = diasFeriadoEnLicencia * horasPorDia;
    const feriadosHs = feriadosBrutoHs - feriadosEnLicenciaHs;
    // Licencias parciales aprobadas (por horas o medio día) de cada día, salvo "Horas extra" (no es tiempo libre).
    const parcialesPorDia = new Map<string, LicenciaParcialDia[]>();
    for (const l of licenciasPorEmpleado.get(e.id) ?? []) {
      if (l.state !== 'validate') continue;
      const tipo = l.holiday_status_id ? l.holiday_status_id[1] : 'Sin tipo';
      if (tipo === TIPO_HORAS_EXTRA) continue;
      const parcial = l.request_unit_hours || l.number_of_days < 1;
      if (!parcial) continue;
      const horas = l.request_unit_hours ? l.number_of_hours_display : l.number_of_days * HORAS_DIA;
      parcialesPorDia.set(l.request_date_from, [...(parcialesPorDia.get(l.request_date_from) ?? []), { tipo, horas }]);
    }
    // Días con alguna licencia aprobada (salvo "Horas extra"): ahí no se calculan horas extra, igual que en la bandeja de Novedades.
    const conLicencia = (d: string) =>
      (licenciasPorEmpleado.get(e.id) ?? []).some(
        (l) => l.state === 'validate' && l.request_date_from <= d && d <= l.request_date_to && (l.holiday_status_id ? l.holiday_status_id[1] : '') !== TIPO_HORAS_EXTRA
      );
    let extrasBaseHs = 0;
    let fichadasTotalHs = 0;
    let fichadasEnLicenciaHs = 0;
    const fichadosEnLicencia: string[] = [];
    const fichados = new Set<string>();
    let tardanzaHs = 0;
    let tardanzaSinCargarHs = 0;
    const diasIncompletos: string[] = [];
    const diasSalidaTemprano: string[] = [];
    for (const [d, horas] of fichadasPorDia.get(e.id) ?? []) {
      const tipoLic = diasConLicenciaCompleta.get(d);
      if (tipoLic && horas > 0) {
        fichadasEnLicenciaHs += horas;
        fichadosEnLicencia.push(`${d} (${round2(horas)} hs, ${tipoLic})`);
        continue;
      }
      fichadasTotalHs += horas;
      if (!esFinDeSemana(d)) fichados.add(d);
      if (d >= inicio && d <= hasta && !esFinDeSemana(d) && !feriados.has(d)) {
        const k = `${e.id}|${d}`;
        const dia = evaluarDia(primeraEntradaPorDia.get(k) ?? null, ultimaSalidaPorDia.get(k) ?? null, parcialesPorDia.get(d) ?? []);
        tardanzaHs += dia.tardeHs;
        tardanzaSinCargarHs += dia.descontarHs;
        if (dia.incompleta) diasIncompletos.push(`${d}: ${dia.incompleta}`);
        if (dia.salidaTempranoHs > 0) diasSalidaTemprano.push(`${d} (${Math.round(dia.salidaTempranoHs * 60)} min antes)`);
      }
      if (d >= desde && d <= hasta && !esFinDeSemana(d) && !feriados.has(d) && !conLicencia(d) && !acreditadoDia.has(`${e.id}|${d}`)) {
        extrasBaseHs += extraRedondeadaHs(horas, ultimaSalidaPorDia.get(`${e.id}|${d}`) ?? null);
      }
    }

    const porTipo = [...tipoHoras.entries()]
      .map(([tipo, horas]) => ({ tipo, horas: round2(horas) }))
      .filter((t) => t.horas > 0)
      .sort((a, b) => b.horas - a.horas);
    // Las "Horas extra" aprobadas no son tiempo libre: no entran al tiempo personal.
    const tiempoPersonalHs = porTipo.filter((t) => t.tipo !== TIPO_HORAS_EXTRA).reduce((s, t) => s + t.horas, 0);
    const extrasAprobadasHs = tipoHoras.get(TIPO_HORAS_EXTRA) ?? 0;

    const pendientes = licencias.filter((l) => l.estado !== 'validate');
    const pendientesHs = pendientes.reduce((s, l) => s + l.horasEnQuincena, 0);

    const saldo = e.x_studio_saldo_banco_horas ?? 0;
    const saldoCalculado = (asignadoTotal.get(e.id) ?? 0) - (tomadoTotal.get(e.id) ?? 0);
    const bancoUsado = tipoHoras.get('Banco de horas') ?? 0;

    const alertas: QuincenaAlerta[] = [];
    if (Math.abs(saldo - saldoCalculado) > TOLERANCIA_HS) {
      alertas.push({
        tipo: 'banco-descuadre',
        nivel: 'error',
        detalle: `El saldo de banco de horas (${round2(saldo)} hs) no coincide con lo asignado menos lo tomado (${round2(saldoCalculado)} hs).`,
      });
    }

    // Dos licencias aprobadas de días completos que se pisan en el mismo día descuentan el día dos veces.
    const diasCompletos = licencias.filter((l) => l.estado === 'validate' && !(leaves.find((x) => x.id === l.id)?.request_unit_hours ?? false));
    const superpuestas = new Set<string>();
    for (let i = 0; i < diasCompletos.length; i++) {
      for (let j = i + 1; j < diasCompletos.length; j++) {
        const a = diasCompletos[i]!;
        const b = diasCompletos[j]!;
        const ini = a.desde > b.desde ? a.desde : b.desde;
        const fin = a.hasta < b.hasta ? a.hasta : b.hasta;
        if (ini <= fin && contarDiasHabiles(ini, fin, feriados) > 0) superpuestas.add(`${a.tipo} y ${b.tipo} el ${ini}`);
      }
    }
    if (superpuestas.size > 0) {
      alertas.push({
        tipo: 'superpuestas',
        nivel: 'error',
        detalle: `Licencias aprobadas que se pisan: ${[...superpuestas].join('; ')}.`,
      });
    }

    if (feriadosHs + tiempoPersonalHs > horasEsperadas + TOLERANCIA_HS) {
      alertas.push({
        tipo: 'exceso',
        nivel: 'error',
        detalle: `Feriados y tiempo personal (${round2(feriadosHs + tiempoPersonalHs)} hs) superan las horas de la quincena (${round2(horasEsperadas)} hs).`,
      });
    }
    if (pendientes.length > 0) {
      alertas.push({
        tipo: 'pendiente',
        nivel: 'aviso',
        detalle: `${pendientes.length} ${pendientes.length === 1 ? 'licencia' : 'licencias'} sin aprobar en el período (${round2(pendientesHs)} hs): todavía no suman al tiempo personal.`,
      });
    }
    if (saldo < -TOLERANCIA_HS) {
      alertas.push({ tipo: 'banco-negativo', nivel: 'aviso', detalle: `Saldo de banco de horas negativo (${round2(saldo)} hs).` });
    }
    if (diasMalContados.length > 0) {
      alertas.push({ tipo: 'dias-licencia', nivel: 'aviso', detalle: `${diasMalContados.join('; ')}. Revisar la licencia.` });
    }
    if (fichadosEnLicencia.length > 0) {
      alertas.push({
        tipo: 'fichada-en-licencia',
        nivel: 'aviso',
        detalle: `Fichó en días con licencia de día completo aprobada: ${fichadosEnLicencia.join('; ')}. Esas horas no se cuentan como trabajadas (el día se paga como la licencia). Si cambió un día de vacaciones por banco, las 8,30 hs al banco se acreditan aparte en Odoo.`,
      });
    }

    const diasTrabajados = fichados.size;
    const diasSinJustificar = Math.max(0, Math.round(Math.max(0, horasEsperadas - feriadosHs - tiempoPersonalHs) / HORAS_DIA) - diasTrabajados);

    const horasDeTipos = (nombres: string[]) => porTipo.filter((t) => nombres.includes(t.tipo)).reduce((s, t) => s + t.horas, 0);
    const ausentismoBaseHs = Math.max(0, horasEsperadas - feriadosHs - horasDeTipos(['Vacaciones']));
    // Días sin fichada ni feriado ni licencia aprobada, contados desde la primera fichada de la persona en el período
    // (antes no se puede saber si faltó o todavía no usaba el kiosco) y sin pasar de hoy.
    const primeraFichada = fichados.size > 0 ? [...fichados].sort()[0]! : null;
    let diasSinFichar = 0;
    if (primeraFichada) {
      const tope = hasta < getArgentinaTodayIso() ? hasta : addDaysIso(getArgentinaTodayIso(), -1);
      for (let d = primeraFichada > inicio ? primeraFichada : inicio; d <= tope; d = addDaysIso(d, 1)) {
        if (esFinDeSemana(d) || feriados.has(d) || fichados.has(d)) continue;
        if (conLicencia(d)) continue;
        diasSinFichar += 1;
      }
    }
    const ausentismoHs = Math.min(ausentismoBaseHs, horasDeTipos(TIPOS_AUSENTISMO) + diasSinFichar * HORAS_DIA);

    return {
      id: e.id,
      nombre: e.name,
      legajo: e.barcode || null,
      cuil: e.identification_id || null,
      convenio: e.x_studio_categora_de_convenio ? e.x_studio_categora_de_convenio[1] : null,
      centroCosto: e.x_studio_centro_de_costo ? e.x_studio_centro_de_costo[1] : null,
      supervisor: e.parent_id ? e.parent_id[1] : null,
      departamento: e.department_id ? e.department_id[1] : null,
      horasPorDia: round2(horasPorDia),
      diasHabiles,
      horasEsperadas: round2(horasEsperadas),
      feriadosHs: round2(feriadosHs),
      tiempoPersonalHs: round2(tiempoPersonalHs),
      porTipo,
      horasATrabajar: round2(Math.max(0, horasEsperadas - feriadosHs - tiempoPersonalHs)),
      fichadasHs: round2(fichadasTotalHs),
      fichadasEnLicenciaHs: round2(fichadasEnLicenciaHs),
      extrasBaseHs: round2(extrasBaseHs),
      extrasAprobadasHs: round2(extrasAprobadasHs),
      diasTrabajados,
      tardanzaHs: round2(tardanzaHs),
      tardanzaSinCargarHs: round2(tardanzaSinCargarHs),
      diasIncompletos: diasIncompletos.sort(),
      diasSalidaTemprano: diasSalidaTemprano.sort(),
      diasLicenciaCompleta,
      feriadosEnLicenciaHs: round2(feriadosEnLicenciaHs),
      feriadosEnLicencia: feriadosEnLicencia.sort((a, b) => a.fecha.localeCompare(b.fecha)),
      injustificadasHs: round2(diasSinJustificar * HORAS_DIA),
      ausentismoHs: round2(ausentismoHs),
      ausentismoBaseHs: round2(ausentismoBaseHs),
      bancoSaldo: round2(saldo),
      bancoAcreditado: round2(bancoAcreditado.get(e.id) ?? 0),
      bancoUsado: round2(bancoUsado),
      pendientesHs: round2(pendientesHs),
      licencias,
      alertas,
    };
  });

  const tipoTotales = new Map<string, { horas: number; empleados: number }>();
  for (const r of rows) {
    for (const t of r.porTipo) {
      const acc = tipoTotales.get(t.tipo) ?? { horas: 0, empleados: 0 };
      acc.horas += t.horas;
      acc.empleados += 1;
      tipoTotales.set(t.tipo, acc);
    }
  }

  const suma = (pick: (r: QuincenaEmpleadoRow) => number) => round2(rows.reduce((s, r) => s + pick(r), 0));

  // Primero los que tienen errores, después avisos, después el resto por nombre.
  const peso = (r: QuincenaEmpleadoRow) => (r.alertas.some((a) => a.nivel === 'error') ? 0 : r.alertas.length > 0 ? 1 : 2);
  rows.sort((a, b) => peso(a) - peso(b) || a.nombre.localeCompare(b.nombre, 'es'));

  return {
    generatedAt: getArgentinaTodayIso(),
    desde,
    hasta,
    diasHabiles: diasHabilesRango,
    feriados: [...feriadosEnRango].sort(),
    fichadasTotal: attendance.length,
    totales: {
      empleados: rows.length,
      horasEsperadas: suma((r) => r.horasEsperadas),
      feriadosHs: suma((r) => r.feriadosHs),
      tiempoPersonalHs: suma((r) => r.tiempoPersonalHs),
      horasATrabajar: suma((r) => r.horasATrabajar),
      ausentismoHs: suma((r) => r.ausentismoHs),
      ausentismoBaseHs: suma((r) => r.ausentismoBaseHs),
      bancoUsado: suma((r) => r.bancoUsado),
      bancoAcreditado: suma((r) => r.bancoAcreditado),
      conAlertas: rows.filter((r) => r.alertas.length > 0).length,
      conErrores: rows.filter((r) => r.alertas.some((a) => a.nivel === 'error')).length,
    },
    porTipo: [...tipoTotales.entries()]
      .map(([tipo, v]) => ({ tipo, horas: round2(v.horas), empleados: v.empleados }))
      .sort((a, b) => b.horas - a.horas),
    rows,
  };
}
