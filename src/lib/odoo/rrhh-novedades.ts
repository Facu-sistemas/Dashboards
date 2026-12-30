import { searchReadAll } from './client';
import { EMPLEADOS_ACTIVOS_FL } from './rrhh-empleados';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { ApiValidationError } from '@/lib/api-helpers';
import { BANCO_HORAS_TYPE_ID, esFinDeSemana, fechaArgentina, HORAS_DIA, OFFSET_ARG_MS, TIPO_HORAS_EXTRA } from './rrhh-quincena';
import { cargarBaseFichaje } from './rrhh-fichaje-base';
import { getEstadosResumen } from '@/lib/supabase/rrhh-resumen-estado';
import { listNovedadesDescartadas, type NovedadDescartada } from '@/lib/supabase/rrhh-novedades-descartadas';
import { leerHorarios } from '@/lib/supabase/rrhh-horarios';
import { TURNO_PLANTA, turnoDelDia } from '@/lib/rrhh-horario';
import { extraRedondeadaHs, horasExtraCrudasHs, JORNADA_FICHADA_HS, type Turno } from '@/lib/rrhh-horas-extra';
import { salidaTempranoHs, TOLERANCIA_SALIDA_TEMPRANO_HS } from '@/lib/rrhh-jornada';

/**
 * Bandeja de novedades: recorre día por día las fichadas de Odoo y lista lo que se sale de la jornada, para que RRHH
 * decida qué fue (banco de horas, enfermedad, trámite…). SOLO LECTURA: acá no se crea ni se aprueba nada.
 *
 * Qué se marca (por empleado y día hábil, sin feriados, hasta ayer):
 *  - `horas-faltantes`: trabajó menos de la jornada y no hay licencia aprobada que cubra la diferencia (ej. se fue antes).
 *  - `sin-salida`: tiene una entrada sin salida (se olvidó de fichar al irse).
 *  - `marca-incompleta`: solo hay una marca "de un minuto" (entrada y salida casi iguales, ej. 14:39–14:39): se olvidó de
 *    fichar al entrar o al salir.
 *  - `sin-fichada`: ese día no fichó y no tiene licencia aprobada que lo cubra.
 *  - `horas-extra`: se quedó bastante después del cierre del turno (14:18) y no se le acreditaron horas al banco ese día.
 *  - `cambio-horario`: cumplió las horas pero entró antes y se fue antes de las 14:18. No se compensa solo: lo
 *    decide RRHH caso por caso, porque hay acuerdos particulares que no valen para el personal de planta.
 */

// Jornada fichada (6:00 a 14:18), cierre del turno y reglas de horas extra: viven en un módulo sin imports de servidor para que
// las pantallas usen el mismo cálculo. Se reexportan acá para no cambiar a quienes ya las importaban de este archivo.
export { CIERRE_TURNO, extraRedondeadaHs, horasExtraCrudasHs, JORNADA_FICHADA_HS, TOLERANCIA_EXTRA_HS } from '@/lib/rrhh-horas-extra';
/** Diferencia que se tolera antes de marcar horas faltantes (15 min: fichar un rato más tarde o antes es normal). */
export const TOLERANCIA_FALTANTE_HS = 0.25;

/** Horas decimales a "1 h 5 min". */
export function minutosTxt(hs: number): string {
  const m = Math.round(hs * 60);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

/** Una marca más corta que esto (entrada y salida casi en el mismo minuto) no es trabajo real: es un fichaje olvidado. */
export const MARCA_MINIMA_HS = 0.25;
/**
 * Una fichada que dura más que esto no es una jornada: el quiosco alterna entrada/salida, así que si alguien se olvida de fichar al
 * irse, su fichada del día siguiente cierra ese registro (ej. 05:57 de un día a 05:57 del otro = 24 hs). Se lee como "entrada sin
 * salida" ese día y "entrada" el siguiente.
 */
export const JORNADA_MAXIMA_HS = 16;
/** Una entrada que llega a menos de esto de una salida del mismo empleado es un rebote del kiosco, no una nueva jornada. */
const REBOTE_KIOSCO_MS = 3 * 60 * 1000;

/** Margen antes de marcar un cambio de horario: el mismo que se tolera en las horas faltantes. */
const TOLERANCIA_HORARIO_MIN = Math.round(TOLERANCIA_FALTANTE_HS * 60);

const aMinutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Minutos que se corrió la entrada respecto de las 6:00 si es un cambio de horario (positivo: llegó tarde; negativo: entró antes
 * y se fue antes de las 14:18); null si está dentro del horario habitual. Entrar antes y quedarse hasta el final no cuenta.
 * Quien tiene otro horario cargado en Administración se compara con el suyo (`turno`).
 */
export function cambioDeHorarioMin(entrada: string, salida: string, turno: Turno = TURNO_PLANTA): number | null {
  const tarde = aMinutos(entrada) - aMinutos(turno.entrada);
  if (tarde > TOLERANCIA_HORARIO_MIN) return tarde;
  if (-tarde > TOLERANCIA_HORARIO_MIN && aMinutos(turno.salida) - aMinutos(salida) > TOLERANCIA_HORARIO_MIN) return tarde;
  return null;
}

const MAX_DIAS_RANGO = 93;

export type NovedadTipo = 'horas-faltantes' | 'sin-salida' | 'marca-incompleta' | 'sin-fichada' | 'horas-extra' | 'cambio-horario';

export interface NovedadLicenciaDia {
  id: number;
  tipo: string;
  estado: 'confirm' | 'validate1' | 'validate';
  /** Horas de esa licencia que caen en este día. */
  horas: number;
}

export interface NovedadRow {
  /** Identifica la novedad de forma estable: empleado|fecha|tipo. */
  clave: string;
  empleadoId: number;
  empleado: string;
  legajo: string | null;
  departamento: string | null;
  fecha: string; // ISO
  tipo: NovedadTipo;
  /** Horas faltantes por haber entrado tarde, aunque después haya completado la jornada. */
  llegadaTarde?: boolean;
  /** Hora de la primera entrada y de la última salida del día (hora argentina, "HH:MM"). */
  entrada: string | null;
  salida: string | null;
  /** Horario que le corresponde ese día (6:00 a 14:18 salvo que tenga otro cargado en Administración). */
  turno: Turno;
  fichadoHs: number;
  /** Horas que quedan sin explicar: faltan (horas-faltantes, sin-fichada) o sobran (horas-extra). */
  horasAResolver: number;
  /** Licencias aprobadas que ya cubren parte del día. */
  cubiertoHs: number;
  /** Licencias sin aprobar que cubrirían el resto: RRHH tiene que aprobarlas en Odoo. */
  pendienteHs: number;
  licencias: NovedadLicenciaDia[];
  saldoBanco: number;
  detalle: string;
  /** Si RRHH la descartó (no hay que cargar nada): quién, por qué y cuándo. La pantalla la oculta salvo que pidan verlas. */
  descartada: NovedadDescartada | null;
}

export interface RrhhNovedadesResult {
  generatedAt: string;
  desde: string;
  hasta: string;
  /** Último día evaluado: hoy no se evalúa porque todavía puede estar trabajando. */
  evaluadoHasta: string;
  jornadaHs: number;
  fichadasTotal: number;
  /** `false` si falta crear la tabla de descartes en Supabase: la bandeja funciona igual pero "Descartar" no guarda. */
  descartesDisponibles: boolean;
  totales: {
    novedades: number;
    empleados: number;
    porTipo: Record<NovedadTipo, number>;
    horasFaltantes: number;
    horasExtra: number;
  };
  rows: NovedadRow[];
}

export type M2o = [number, string] | false;

type EmployeeRow = {
  id: number;
  name: string;
  department_id: M2o;
  resource_calendar_id: M2o;
  barcode: string | false;
  x_studio_fecha_ingreso: string | false;
  x_studio_saldo_banco_horas: number;
};

type AttendanceRow = {
  employee_id: M2o;
  check_in: string;
  check_out: string | false;
  worked_hours: number;
};

export type LeaveRow = {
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

type GlobalLeaveRow = { calendar_id: M2o; date_from: string; date_to: string };

type AllocationRow = { employee_id: M2o; date_from: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Datetime de Odoo (UTC) -> "HH:MM" en hora argentina. */
export function horaArgentina(utc: string): string {
  const ms = Date.parse(`${utc.replace(' ', 'T')}Z`) - OFFSET_ARG_MS;
  return new Date(ms).toISOString().slice(11, 16);
}

function validarRango(desde: string, hasta: string) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(desde) || !iso.test(hasta)) throw new ApiValidationError('Fechas inválidas (usar YYYY-MM-DD)');
  if (hasta < desde) throw new ApiValidationError('La fecha "hasta" es anterior a "desde"');
  if (addDaysIso(desde, MAX_DIAS_RANGO) < hasta) throw new ApiValidationError(`El rango no puede superar ${MAX_DIAS_RANGO} días`);
}

/** Horas de una licencia que caen en el día `d` (0 si no lo toca). Las de varios días cubren la jornada completa. */
export function horasDeLicenciaEnDia(l: LeaveRow, d: string): number {
  if (d < l.request_date_from || d > l.request_date_to) return 0;
  if (l.request_unit_hours) return l.number_of_hours_display;
  if (l.request_date_from === l.request_date_to) return Math.min(HORAS_DIA, l.number_of_days * HORAS_DIA);
  return HORAS_DIA;
}

export async function getRrhhNovedades(desde: string, hasta: string): Promise<RrhhNovedadesResult> {
  validarRango(desde, hasta);

  const hoy = getArgentinaTodayIso();
  const evaluadoHasta = hasta < hoy ? hasta : addDaysIso(hoy, -1);

  const [employees, attendance, leaves, globalLeaves, acreditaciones, baseFichaje, estadosResumen, horarios] = await Promise.all([
    searchReadAll<EmployeeRow>({
      model: 'hr.employee',
      domain: EMPLEADOS_ACTIVOS_FL,
      fields: ['name', 'department_id', 'resource_calendar_id', 'barcode', 'x_studio_fecha_ingreso', 'x_studio_saldo_banco_horas'],
      order: 'name asc',
    }),
    searchReadAll<AttendanceRow>({
      model: 'hr.attendance',
      // Los check_in vienen en UTC y Argentina es UTC-3: el día local arranca a las 03:00 UTC.
      domain: [
        ['check_in', '>=', `${desde} 03:00:00`],
        ['check_in', '<', `${addDaysIso(hasta, 1)} 03:00:00`],
      ],
      fields: ['employee_id', 'check_in', 'check_out', 'worked_hours'],
      order: 'check_in asc',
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
    }),
    searchReadAll<GlobalLeaveRow>({
      model: 'resource.calendar.leaves',
      domain: [
        ['resource_id', '=', false],
        ['date_from', '<=', `${addDaysIso(hasta, 1)} 23:59:59`],
        ['date_to', '>=', `${desde} 00:00:00`],
      ],
      fields: ['calendar_id', 'date_from', 'date_to'],
    }),
    // Horas extra ya acreditadas al banco de horas: una asignación con fecha de ese día resuelve la novedad de horas extra.
    searchReadAll<AllocationRow>({
      model: 'hr.leave.allocation',
      domain: [
        ['holiday_status_id', '=', BANCO_HORAS_TYPE_ID],
        ['state', 'in', ['confirm', 'validate1', 'validate']],
        ['date_from', '>=', desde],
        ['date_from', '<=', hasta],
      ],
      fields: ['employee_id', 'date_from'],
    }),
    cargarBaseFichaje(),
    getEstadosResumen(),
    leerHorarios(),
  ]);

  const acreditado = new Set<string>();
  for (const a of acreditaciones) if (a.employee_id) acreditado.add(`${a.employee_id[0]}|${String(a.date_from).slice(0, 10)}`);

  const feriadosPorCalendario = new Map<number, Set<string>>();
  for (const g of globalLeaves) {
    if (!g.calendar_id) continue;
    const dias = feriadosPorCalendario.get(g.calendar_id[0]) ?? new Set<string>();
    for (let d = fechaArgentina(g.date_from); d <= fechaArgentina(g.date_to); d = addDaysIso(d, 1)) dias.add(d);
    feriadosPorCalendario.set(g.calendar_id[0], dias);
  }

  // empleado -> día -> fichadas
  const fichadas = new Map<number, Map<string, AttendanceRow[]>>();
  /** "empleado|día" de las entradas que quedaron abiertas y cuya salida real fue absorbida por la fichada del día siguiente. */
  const partidas = new Map<string, number>();
  const agregar = (empleadoId: number, dia: string, a: AttendanceRow) => {
    const porDia = fichadas.get(empleadoId) ?? new Map<string, AttendanceRow[]>();
    const lista = porDia.get(dia) ?? [];
    lista.push(a);
    porDia.set(dia, lista);
    fichadas.set(empleadoId, porDia);
  };
  for (const a of attendance) {
    if (!a.employee_id) continue;
    const empId = a.employee_id[0];
    const dia = fechaArgentina(a.check_in);
    // Partida: la cerró la fichada de otro día (cruza la medianoche o dura más que una jornada). En planta no hay turnos nocturnos.
    if (a.check_out && (a.worked_hours > JORNADA_MAXIMA_HS || fechaArgentina(a.check_out) !== fechaArgentina(a.check_in))) {
      // Fichaje doble: el kiosco abrió una entrada a segundos de una salida real del mismo empleado y quedó colgada hasta el día siguiente.
      // No es una jornada ni una falta de salida: se ignora (la salida real ya está en la fichada anterior).
      const entrada = Date.parse(`${a.check_in.replace(' ', 'T')}Z`);
      const rebote = attendance.some((o) => {
        if (o === a || !o.check_out || !o.employee_id || o.employee_id[0] !== empId) return false;
        const gap = entrada - Date.parse(`${o.check_out.replace(' ', 'T')}Z`);
        return gap >= 0 && gap <= REBOTE_KIOSCO_MS;
      });
      if (rebote) continue;
      // Ese día queda como entrada sin salida; la "salida" fue en realidad la entrada del día en que se cerró.
      partidas.set(`${empId}|${dia}`, a.worked_hours);
      agregar(empId, dia, { ...a, check_out: false, worked_hours: 0 });
      const diaCierre = fechaArgentina(a.check_out);
      if (diaCierre !== dia) {
        const yaTiene = (fichadas.get(empId)?.get(diaCierre)?.length ?? 0) > 0;
        const posteriores = attendance.some((o) => o.employee_id && o.employee_id[0] === empId && fechaArgentina(o.check_in) === diaCierre);
        if (!yaTiene && !posteriores) agregar(empId, diaCierre, { ...a, check_in: a.check_out, check_out: false, worked_hours: 0 });
      }
      continue;
    }
    agregar(empId, dia, a);
  }

  const licenciasPorEmpleado = new Map<number, LeaveRow[]>();
  for (const l of leaves) {
    if (!l.employee_id) continue;
    const lista = licenciasPorEmpleado.get(l.employee_id[0]) ?? [];
    lista.push(l);
    licenciasPorEmpleado.set(l.employee_id[0], lista);
  }

  const detectadas: Omit<NovedadRow, 'descartada'>[] = [];

  for (const e of employees) {
    // Los que RRHH marcó en Administración ("ignorar" o "reporte perfecto") no se controlan: no generan novedades.
    if (estadosResumen.has(e.id)) continue;
    const porDia = fichadas.get(e.id) ?? new Map<string, AttendanceRow[]>();
    // Quien nunca usó el kiosco no se evalúa, salvo que figure en la nómina de la Planilla con un convenio que ficha (ver rrhh-fichaje-base.ts).
    const inicio = baseFichaje.inicioEvaluacion(e, desde);
    if (!inicio) continue;
    const feriados = (e.resource_calendar_id ? feriadosPorCalendario.get(e.resource_calendar_id[0]) : undefined) ?? new Set<string>();
    const licencias = licenciasPorEmpleado.get(e.id) ?? [];

    for (let d = inicio; d <= evaluadoHasta; d = addDaysIso(d, 1)) {
      if (esFinDeSemana(d) || feriados.has(d)) continue;

      const delDia: NovedadLicenciaDia[] = licencias
        .map((l) => ({
          id: l.id,
          tipo: l.holiday_status_id ? l.holiday_status_id[1] : 'Sin tipo',
          estado: l.state,
          horas: round2(horasDeLicenciaEnDia(l, d)),
        }))
        .filter((l) => l.horas > 0);
      // "Horas extra" (lo que RRHH aprueba para pagar) no es una ausencia: no cubre la jornada, resuelve la novedad de horas extra.
      const extraAprobada = delDia.some((l) => l.tipo === TIPO_HORAS_EXTRA && l.estado === 'validate');
      const cubiertoHs = delDia.filter((l) => l.estado === 'validate' && l.tipo !== TIPO_HORAS_EXTRA).reduce((s, l) => s + l.horas, 0);
      const pendienteHs = delDia.filter((l) => l.estado !== 'validate' && l.tipo !== TIPO_HORAS_EXTRA).reduce((s, l) => s + l.horas, 0);

      // Día cubierto entero por licencias aprobadas (vacaciones, enfermedad, banco de horas de día completo…): nada que revisar.
      if (cubiertoHs >= HORAS_DIA - TOLERANCIA_FALTANTE_HS) continue;

      const marcas = porDia.get(d) ?? [];
      const turno = turnoDelDia(horarios.porEmpleado.get(e.id), d);
      const base = {
        turno,
        empleadoId: e.id,
        empleado: e.name,
        legajo: e.barcode || null,
        departamento: e.department_id ? e.department_id[1] : null,
        fecha: d,
        licencias: delDia,
        cubiertoHs: round2(cubiertoHs),
        pendienteHs: round2(pendienteHs),
        saldoBanco: round2(e.x_studio_saldo_banco_horas ?? 0),
      };

      if (marcas.length === 0) {
        detectadas.push({
          ...base,
          clave: `${e.id}|${d}|sin-fichada`,
          tipo: 'sin-fichada',
          entrada: null,
          salida: null,
          fichadoHs: 0,
          horasAResolver: round2(HORAS_DIA - cubiertoHs),
          detalle: 'No fichó en todo el día y no tiene una licencia aprobada que lo cubra.',
        });
        continue;
      }

      const entrada = horaArgentina(marcas[0]!.check_in);
      const cerradas = marcas.filter((m) => m.check_out);
      const ultimaSalida = cerradas.length > 0 ? cerradas[cerradas.length - 1]!.check_out : false;
      const salida = ultimaSalida ? horaArgentina(ultimaSalida) : null;
      const fichadoHs = round2(marcas.reduce((s, m) => s + (m.check_out ? m.worked_hours : 0), 0));

      if (marcas.some((m) => !m.check_out)) {
        detectadas.push({
          ...base,
          clave: `${e.id}|${d}|sin-salida`,
          tipo: 'sin-salida',
          entrada,
          salida,
          fichadoHs,
          horasAResolver: 0,
          detalle: partidas.has(`${e.id}|${d}`)
            ? `Fichó la entrada a las ${entrada} y no fichó la salida: la fichada del día siguiente cerró ese registro (duraba ${round2(partidas.get(`${e.id}|${d}`)!)} hs). Hay que cargar la salida real.`
            : `Fichó la entrada a las ${entrada} y no fichó la salida: hay que corregir el horario real.`,
        });
        continue;
      }

      if (fichadoHs < MARCA_MINIMA_HS) {
        detectadas.push({
          ...base,
          clave: `${e.id}|${d}|marca-incompleta`,
          tipo: 'marca-incompleta',
          entrada,
          salida,
          fichadoHs,
          horasAResolver: round2(Math.max(0, HORAS_DIA - cubiertoHs)),
          detalle: `Solo hay una marca de ${entrada}${salida && salida !== entrada ? ` a ${salida}` : ''} (${fichadoHs} hs): probablemente se olvidó de fichar al entrar o al salir.`,
        });
        continue;
      }

      const faltan = JORNADA_FICHADA_HS - fichadoHs - cubiertoHs;

      // Llegada tarde compensada con salida posterior (o jornada corrida antes): no aparece como horas faltantes ni extra, pero
      // RRHH la tiene que ver. Solo en días sin licencias, cuando las horas están completas.
      if (faltan <= TOLERANCIA_FALTANTE_HS && cubiertoHs === 0 && salida) {
        const tarde = cambioDeHorarioMin(entrada, salida, turno);
        if (tarde !== null && tarde > 0) {
          // Llegar tarde son horas faltantes aunque después se haya quedado: no se compensa solo (criterio de RRHH, 16/12).
          detectadas.push({
            ...base,
            clave: `${e.id}|${d}|horas-faltantes`,
            tipo: 'horas-faltantes',
            llegadaTarde: true,
            entrada,
            salida,
            fichadoHs,
            horasAResolver: round2(tarde / 60),
            detalle: `Llegó ${minutosTxt(tarde / 60)} tarde (${entrada}) y salió a las ${salida}. Quedarse después no lo compensa solo: RRHH lo clasifica o lo descarta si hay un acuerdo.`,
          });
        } else if (tarde !== null) {
          detectadas.push({
            ...base,
            clave: `${e.id}|${d}|cambio-horario`,
            tipo: 'cambio-horario',
            entrada,
            salida,
            fichadoHs,
            horasAResolver: round2(Math.abs(tarde) / 60),
            detalle: `Trabajó de ${entrada} a ${salida}: entró ${minutosTxt(-tarde / 60)} antes y se fue antes de las ${turno.salida}. No se compensa solo; RRHH decide.`,
          });
        }
      }

      // Salida antes de las 14:18 sin licencia ese día (más de 2 min): no se pueden ir sin justificación, así que RRHH la tiene que
      // clasificar aunque las horas del día estén casi completas (criterio de RRHH, 30/11).
      const tempranoHs = cubiertoHs === 0 ? salidaTempranoHs(salida, turno.salida) : 0;
      const yaDetectada = detectadas.some((x) => x.clave === `${e.id}|${d}|cambio-horario` || x.clave === `${e.id}|${d}|horas-faltantes`);
      if (faltan <= TOLERANCIA_FALTANTE_HS && tempranoHs > TOLERANCIA_SALIDA_TEMPRANO_HS && !yaDetectada) {
        detectadas.push({
          ...base,
          clave: `${e.id}|${d}|horas-faltantes`,
          tipo: 'horas-faltantes',
          entrada,
          salida,
          fichadoHs,
          horasAResolver: round2(tempranoHs),
          detalle: `Se fue a las ${salida}, ${minutosTxt(tempranoHs)} antes de las ${turno.salida}, sin licencia. No se puede ir sin justificación: RRHH lo clasifica (trámite, banco, sin goce…).`,
        });
      }

      if (faltan > TOLERANCIA_FALTANTE_HS) {
        detectadas.push({
          ...base,
          clave: `${e.id}|${d}|horas-faltantes`,
          tipo: 'horas-faltantes',
          entrada,
          salida,
          fichadoHs,
          horasAResolver: round2(faltan),
          detalle: `Trabajó de ${entrada} a ${salida} (${fichadoHs} hs) y le faltan ${round2(faltan)} hs para completar la jornada.`,
        });
      } else if (cubiertoHs === 0 && !extraAprobada && !acreditado.has(`${e.id}|${d}`) && extraRedondeadaHs(fichadoHs, ultimaSalida, turno.salida) > 0) {
        // Se cuentan desde el cierre del turno (14:18): llegar antes no suma (ver horasExtraCrudasHs).
        const sobran = extraRedondeadaHs(fichadoHs, ultimaSalida, turno.salida);
        detectadas.push({
          ...base,
          clave: `${e.id}|${d}|horas-extra`,
          tipo: 'horas-extra',
          entrada,
          salida,
          fichadoHs,
          horasAResolver: round2(sobran),
          detalle: `Trabajó de ${entrada} a ${salida} (${fichadoHs} hs): ${round2(sobran)} hs extra desde las ${turno.salida} (tiempo exacto: ${minutosTxt(horasExtraCrudasHs(fichadoHs, ultimaSalida, turno.salida))}).`,
        });
      }
    }
  }

  // Lo más reciente primero; dentro del día, por nombre.
  detectadas.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.empleado.localeCompare(b.empleado, 'es')));

  // Las que RRHH ya descartó se devuelven marcadas (la pantalla las oculta) y no suman en los totales.
  const descartes = await listNovedadesDescartadas(desde, hasta);
  const todas: NovedadRow[] = detectadas.map((r) => ({ ...r, descartada: descartes.map.get(r.clave) ?? (r.llegadaTarde ? descartes.map.get(`${r.empleadoId}|${r.fecha}|cambio-horario`) : null) ?? null }));
  const rows = todas.filter((r) => !r.descartada);

  const porTipo: Record<NovedadTipo, number> = { 'horas-faltantes': 0, 'sin-salida': 0, 'marca-incompleta': 0, 'sin-fichada': 0, 'horas-extra': 0, 'cambio-horario': 0 };
  for (const r of rows) porTipo[r.tipo] += 1;

  return {
    generatedAt: hoy,
    desde,
    hasta,
    evaluadoHasta,
    jornadaHs: JORNADA_FICHADA_HS,
    fichadasTotal: attendance.length,
    descartesDisponibles: descartes.lista,
    totales: {
      novedades: rows.length,
      empleados: new Set(rows.map((r) => r.empleadoId)).size,
      porTipo,
      horasFaltantes: round2(rows.filter((r) => r.tipo === 'horas-faltantes' || r.tipo === 'sin-fichada').reduce((s, r) => s + r.horasAResolver, 0)),
      horasExtra: round2(rows.filter((r) => r.tipo === 'horas-extra').reduce((s, r) => s + r.horasAResolver, 0)),
    },
    rows: todas,
  };
}
