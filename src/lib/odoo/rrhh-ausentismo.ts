import { searchReadAll } from './client';
import { EMPLEADOS_ACTIVOS_FL } from './rrhh-empleados';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { ApiValidationError } from '@/lib/api-helpers';
import { withTtlCache, cacheKey } from '@/lib/cache';
import { getEstadosResumen } from '@/lib/supabase/rrhh-resumen-estado';
import { leerHorarios } from '@/lib/supabase/rrhh-horarios';
import { fechaArgentina } from './rrhh-quincena';
import { cargarBaseFichaje, CONVENIOS_QUE_FICHAN } from './rrhh-fichaje-base';
import { leerNominaOdoo } from './rrhh-nomina';
import {
  evaluarEmpleadoAusentismo,
  HORAS_DIA_AUSENTISMO,
  JORNADA_PERFECTA,
  INICIO_DATOS_CONFIABLES,
  type AusentismoEvento,
  type BaseDia,
  type DiaFichado,
  type EmpleadoAus,
  type LicenciaAus,
} from '@/lib/rrhh-ausentismo';

/**
 * Ausentismo por horas (RRHH > Ausentismo). SOLO LECTURA de Odoo. Las reglas están en `lib/rrhh-ausentismo.ts`.
 *
 * Quién entra: todos los empleados activos, cada uno desde su ingreso (RRHH, 29/12/2026). Las ausencias se cuentan desde su primera fichada
 * (o desde que arrancó el kiosco): antes no se puede saber si faltó o todavía no fichaba. Van con jornada perfecta (cero ausencias) quienes
 * no fichan (ver rrhh-fichaje-base.ts), los marcados "ignorar" en Administración y los de `JORNADA_PERFECTA`.
 * El último día que se mide es AYER: el día en curso no cerró (quien todavía no llegó no es una falta).
 */

const MAX_DIAS = 93;
const MARGEN_LICENCIAS = 60;

type M2o = [number, string] | false;

type EmpleadoRow = {
  id: number;
  name: string;
  department_id: M2o;
  resource_calendar_id: M2o;
  barcode: string | false;
  x_studio_centro_de_costo: M2o;
  x_studio_fecha_ingreso: string | false;
};

type LeaveRow = {
  employee_id: M2o;
  holiday_status_id: M2o;
  request_date_from: string;
  request_date_to: string;
  number_of_hours_display: number;
  number_of_days: number;
  request_unit_hours: boolean;
  name: string | false;
};

type AsistenciaRow = { employee_id: M2o; check_in: string; check_out: string | false };
type FeriadoRow = { calendar_id: M2o; date_from: string; date_to: string };

export interface RrhhAusentismoResult {
  generatedAt: string;
  /** Desde cuándo se mide: lo pedido, pero nunca antes de `inicioDatos`. */
  desde: string;
  /** Primer día con fichaje confiable (ver `INICIO_DATOS_CONFIABLES`). */
  inicioDatos: string;
  /** Lo pedido. */
  hastaPedido: string;
  /** Último día medido (ayer, si el rango llega hasta hoy o más). */
  hasta: string;
  hoy: string;
  empleadosEvaluados: number;
  /** Personas que suman horas disponibles y nunca ausencia: dueños, gerentes, viajantes y quienes no fichan. */
  jornadaPerfecta: string[];
  sectores: string[];
  /** Horas disponibles por día y sector. */
  base: BaseDia[];
  /** Días en que cada persona podía asistir (8,30 hs cada uno), para el porcentaje por persona. */
  diasPorEmpleado: Record<number, string[]>;
  /** Cada ausencia con su motivo. */
  eventos: AusentismoEvento[];
}

function validarRango(desde: string, hasta: string) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(desde) || !iso.test(hasta)) throw new ApiValidationError('Fechas inválidas (usar YYYY-MM-DD)');
  if (hasta < desde) throw new ApiValidationError('La fecha "hasta" es anterior a "desde"');
  if (addDaysIso(desde, MAX_DIAS) < hasta) throw new ApiValidationError(`El rango no puede superar ${MAX_DIAS} días`);
}

export function getRrhhAusentismo(desde: string, hasta: string): Promise<RrhhAusentismoResult> {
  validarRango(desde, hasta);
  // Un minuto alcanza para juntar los pedidos de una misma tanda de clics sin mostrar datos viejos.
  return withTtlCache(cacheKey('rrhh-ausentismo', { desde, hasta }), 60_000, () => calcular(desde, hasta));
}

/** "GERENTE GENERAL / PRODUCCION / COLCHONES" -> "PRODUCCION / COLCHONES": el prefijo es común a todos y no aporta. */
function nombreSector(nombre: string): string {
  return nombre.replace(/^GERENTE GENERAL \/ /, '');
}

async function calcular(desdePedido: string, hasta: string): Promise<RrhhAusentismoResult> {
  const desde = desdePedido > INICIO_DATOS_CONFIABLES ? desdePedido : INICIO_DATOS_CONFIABLES;
  const hoy = getArgentinaTodayIso();
  const ayer = addDaysIso(hoy, -1);
  const cierre = hasta < ayer ? hasta : ayer;
  const vacio: RrhhAusentismoResult = {
    generatedAt: new Date().toISOString(),
    desde,
    inicioDatos: INICIO_DATOS_CONFIABLES,
    hastaPedido: hasta,
    hasta: cierre,
    hoy,
    empleadosEvaluados: 0,
    jornadaPerfecta: [],
    sectores: [],
    base: [],
    diasPorEmpleado: {},
    eventos: [],
  };
  if (desde > cierre) return { ...vacio, desde: desdePedido > cierre ? desdePedido : desde };

  const [empleados, leaves, asistencias, feriadosRows, base, estados, nomina, horarios] = await Promise.all([
    searchReadAll<EmpleadoRow>({
      model: 'hr.employee',
      domain: EMPLEADOS_ACTIVOS_FL,
      fields: ['name', 'department_id', 'resource_calendar_id', 'barcode', 'x_studio_centro_de_costo', 'x_studio_fecha_ingreso'],
      order: 'name asc',
    }),
    searchReadAll<LeaveRow>({
      model: 'hr.leave',
      domain: [
        ['state', '=', 'validate'],
        // Con margen a los dos lados para reconocer las enfermedades largas, que se renuevan en varias licencias seguidas.
        ['request_date_from', '<=', addDaysIso(cierre, MARGEN_LICENCIAS)],
        ['request_date_to', '>=', addDaysIso(desde, -MARGEN_LICENCIAS)],
      ],
      fields: ['employee_id', 'holiday_status_id', 'request_date_from', 'request_date_to', 'number_of_hours_display', 'number_of_days', 'request_unit_hours', 'name'],
    }),
    searchReadAll<AsistenciaRow>({
      model: 'hr.attendance',
      // check_in viene en UTC y Argentina es UTC-3: el día local arranca a las 03:00 UTC.
      domain: [
        ['check_in', '>=', `${desde} 03:00:00`],
        ['check_in', '<', `${addDaysIso(cierre, 1)} 03:00:00`],
      ],
      fields: ['employee_id', 'check_in', 'check_out'],
    }),
    searchReadAll<FeriadoRow>({
      model: 'resource.calendar.leaves',
      domain: [
        ['resource_id', '=', false],
        ['date_from', '<=', `${addDaysIso(cierre, MARGEN_LICENCIAS)} 23:59:59`],
        ['date_to', '>=', `${addDaysIso(desde, -MARGEN_LICENCIAS)} 00:00:00`],
      ],
      fields: ['calendar_id', 'date_from', 'date_to'],
    }),
    cargarBaseFichaje(),
    getEstadosResumen(),
    leerNominaOdoo().catch(() => null),
    leerHorarios(),
  ]);

  // Los mismos feriados para todos: los de los calendarios que usan los empleados. Alguno tiene asignado un calendario de Odoo sin feriados
  // cargados y le sumaría días hábiles de más.
  const calendarios = new Set(empleados.flatMap((e) => (e.resource_calendar_id ? [e.resource_calendar_id[0]] : [])));
  const feriados = new Set<string>();
  for (const g of feriadosRows) {
    if (!g.calendar_id || !calendarios.has(g.calendar_id[0])) continue;
    for (let d = fechaArgentina(g.date_from); d <= fechaArgentina(g.date_to); d = addDaysIso(d, 1)) feriados.add(d);
  }

  const licenciasPorEmpleado = new Map<number, LicenciaAus[]>();
  for (const l of leaves) {
    if (!l.employee_id) continue;
    const tipo = l.holiday_status_id ? l.holiday_status_id[1] : 'Sin tipo';
    // Igual que la conciliación de Horas: de día completo si no es por horas y son días enteros; si no, parcial (cuenta el primer día).
    const completa = !l.request_unit_hours && l.number_of_days >= 1 && Math.abs(l.number_of_days - Math.round(l.number_of_days)) < 0.01;
    const horas = l.request_unit_hours ? l.number_of_hours_display : l.number_of_days * HORAS_DIA_AUSENTISMO;
    const lista = licenciasPorEmpleado.get(l.employee_id[0]) ?? [];
    lista.push({ tipo, desde: l.request_date_from, hasta: l.request_date_to, completa, horas, descripcion: l.name || '' });
    licenciasPorEmpleado.set(l.employee_id[0], lista);
  }

  // Rebote del kiosco: una entrada a segundos de una salida del mismo empleado no es una jornada (mismo filtro que la conciliación de Horas).
  const salidasPorEmpleado = new Map<number, number[]>();
  for (const a of asistencias) {
    if (!a.employee_id || !a.check_out) continue;
    const lista = salidasPorEmpleado.get(a.employee_id[0]) ?? [];
    lista.push(Date.parse(`${a.check_out.replace(' ', 'T')}Z`));
    salidasPorEmpleado.set(a.employee_id[0], lista);
  }
  const fichadasPorEmpleado = new Map<number, Map<string, DiaFichado>>();
  for (const a of asistencias) {
    if (!a.employee_id) continue;
    const entradaMs = Date.parse(`${a.check_in.replace(' ', 'T')}Z`);
    if ((salidasPorEmpleado.get(a.employee_id[0]) ?? []).some((s) => entradaMs - s >= 0 && entradaMs - s <= 3 * 60 * 1000)) continue;
    const dia = fechaArgentina(a.check_in);
    const porDia = fichadasPorEmpleado.get(a.employee_id[0]) ?? new Map<string, DiaFichado>();
    const previo = porDia.get(dia);
    const entrada = !previo?.entrada || a.check_in < previo.entrada ? a.check_in : previo.entrada;
    const salida = a.check_out && (!previo?.salida || a.check_out > previo.salida) ? a.check_out : (previo?.salida ?? null);
    porDia.set(dia, { entrada, salida });
    fichadasPorEmpleado.set(a.employee_id[0], porDia);
  }

  const baseAgregada = new Map<string, { horas: number; personas: number }>();
  const diasPorEmpleado: Record<number, string[]> = {};
  const eventos: AusentismoEvento[] = [];
  const sectores = new Set<string>();
  const jornadaPerfecta: string[] = [];
  let evaluados = 0;

  for (const e of empleados) {
    const perfecta = estados.get(e.id) === 'ignorar' || JORNADA_PERFECTA.has(e.id);
    const inicio = perfecta ? null : base.inicioEvaluacion({ id: e.id, name: e.name, barcode: e.barcode, x_studio_fecha_ingreso: e.x_studio_fecha_ingreso }, desde);
    const sector = nombreSector((e.x_studio_centro_de_costo ? e.x_studio_centro_de_costo[1] : e.department_id ? e.department_id[1] : '') || 'Sin centro de costo');
    // Sin la nómina (falla la lectura) no se sabe el convenio: no se cuentan llegadas tarde para no inventar atrasos.
    const turnoSeis = CONVENIOS_QUE_FICHAN.has(nomina?.porEmpleado.get(e.id)?.convenio ?? '');
    const emp: EmpleadoAus = {
      id: e.id,
      nombre: e.name,
      sector,
      ingreso: e.x_studio_fecha_ingreso || '',
      inicio,
      turnoSeis,
      horarios: horarios.porEmpleado.get(e.id),
      feriados,
      licencias: licenciasPorEmpleado.get(e.id) ?? [],
      fichadas: fichadasPorEmpleado.get(e.id) ?? new Map<string, DiaFichado>(),
    };
    const r = evaluarEmpleadoAusentismo(emp, desde, cierre, ayer);
    if (r.base.length === 0) continue;
    evaluados += 1;
    if (inicio === null) jornadaPerfecta.push(e.name);
    diasPorEmpleado[e.id] = r.base.map((b) => b.fecha);
    sectores.add(sector);
    for (const b of r.base) {
      const k = `${b.fecha}|${sector}`;
      const prev = baseAgregada.get(k) ?? { horas: 0, personas: 0 };
      baseAgregada.set(k, { horas: prev.horas + b.horas, personas: prev.personas + 1 });
    }
    eventos.push(...r.eventos);
  }

  return {
    ...vacio,
    empleadosEvaluados: evaluados,
    jornadaPerfecta,
    sectores: [...sectores].sort((a, b) => a.localeCompare(b, 'es')),
    base: [...baseAgregada.entries()]
      .map(([k, v]) => {
        const [fecha, sector] = k.split('|') as [string, string];
        return { fecha, sector, horas: Math.round(v.horas * 100) / 100, personas: v.personas };
      })
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sector.localeCompare(b.sector, 'es')),
    diasPorEmpleado,
    eventos: eventos.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.empleado.localeCompare(b.empleado, 'es')),
  };
}
