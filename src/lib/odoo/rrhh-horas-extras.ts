import { searchReadAll } from './client';
import { addDaysIso } from '@/lib/date';
import { BANCO_HORAS_TYPE_ID, getRrhhQuincena, TIPO_HORAS_EXTRA } from './rrhh-quincena';
import { leerNominaOdoo } from './rrhh-nomina';
import { legajoNumero } from '@/lib/rrhh-sheet';
import { TIPO_SIN_GOCE } from '@/lib/rrhh-jornada';
import { turnoDelDia } from '@/lib/rrhh-horario';
import { leerHorarios } from '@/lib/supabase/rrhh-horarios';
import { leerExcepciones, leerPagos, type AjustePago, type Excepcion } from '@/lib/supabase/rrhh-horas-extras';
import {
  aHoras,
  alertasPersona,
  aPagar,
  aplicarExcepcion,
  cuentaDia,
  fichadaDesdeOdoo,
  hms,
  segundosTurno,
  tiempoExtraDia,
  tipoDia,
  totalQuincena,
  type Alerta,
  type DiaParaAlertas,
  type FichadaArg,
  type TipoDia,
} from '@/lib/rrhh-horas-extras-reglas';

/**
 * RRHH > Horas extras (plan `docs/Plan_tab_horas_extras_para_Facu.md`). SOLO LECTURA de Odoo: fichadas (`hr.attendance`),
 * feriados, licencias y banco (vía `getRrhhQuincena`), y convenio / tipo de liquidación (`leerNominaOdoo`). Lo manual
 * (excepciones por legajo y ajustes de "a pagar") sale de Supabase. Las reglas están en `rrhh-horas-extras-reglas.ts`.
 *
 * No se usa `overtime_hours` ni las "Horas extra" nativas de Odoo: las calcula contra el horario e incluye la entrada
 * temprana (en la 2Q nov dan 257,68 h).
 */

type M2o = [number, string] | false;
type AttendanceRow = { employee_id: M2o; worked_hours: number; check_in: string; check_out: string | false };
type AllocationRow = { employee_id: M2o; number_of_hours_display: number; date_from?: string | false };

export interface HorasExtrasDia {
  fecha: string;
  tipo: TipoDia;
  /** Primera entrada y última salida del día, "HH:MM:SS" en hora argentina. */
  entrada: string | null;
  salida: string | null;
  registros: number;
  segundos: number;
  horas: number;
  cuenta: boolean;
  /** Por qué el día no suma, en palabras (null si suma o si no hay nada que explicar). */
  motivo: string | null;
  /** El motivo es un error (sin salida, salida cargada, cruza de día): el día queda en 0 y bloquea. */
  esError: boolean;
  /** Minutos que llegó tarde (día hábil, después de las 6:00). */
  tardeMin: number;
}

export interface HorasExtrasRow {
  empleadoId: number;
  legajo: number | null;
  nombre: string;
  centroCosto: string;
  tipoLiquidacion: string;
  convenio: string;
  mensualizado: boolean;
  diasQueCuentan: number;
  horasExactas: number;
  /** R4: horas exactas truncadas a la hora entera. */
  base: number;
  excepcion: Excepcion | null;
  /** Base después de la excepción (o 0 si es mensualizado). */
  calculado: number;
  calculadoNota: string | null;
  aPagar: number;
  origenAPagar: 'calculo' | 'persona';
  ajuste: AjustePago | null;
  /** A pagar − calculado. */
  diferencia: number;
  alertas: Alerta[];
  dias: HorasExtrasDia[];
}

export interface HorasExtrasResult {
  generatedAt: string;
  desde: string;
  hasta: string;
  /** Todas las fechas de la quincena, en orden (columnas de la matriz). */
  fechas: string[];
  feriados: string[];
  /** Si las tablas de Supabase existen (si no, se calcula sin excepciones ni ajustes). */
  tablas: { excepciones: boolean; pagos: boolean };
  totales: {
    aPagar: number;
    calculado: number;
    horasExactas: number;
    personasConHoras: number;
    errores: number;
    avisos: number;
  };
  /** Con algún error sin resolver no se pasa a la Planilla (plan, B.7). */
  bloqueado: boolean;
  rows: HorasExtrasRow[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const coma = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });

export async function getRrhhHorasExtras(desde: string, hasta: string): Promise<HorasExtrasResult> {
  // getRrhhQuincena valida el rango y trae empleados, feriados, licencias, llegadas tarde y permisos sin goce.
  const quincena = await getRrhhQuincena(desde, hasta, { sinIgnorados: true });

  // Mismas consultas (mismos parámetros) que getRrhhQuincena: salen del cache corto, no vuelven a pegarle a Odoo.
  const [attendance, asignacionesBanco, nomina, excepciones, pagos, horarios] = await Promise.all([
    searchReadAll<AttendanceRow>({
      model: 'hr.attendance',
      domain: [
        ['check_in', '>=', `${desde} 03:00:00`],
        ['check_in', '<', `${addDaysIso(hasta, 1)} 03:00:00`],
      ],
      fields: ['employee_id', 'worked_hours', 'check_in', 'check_out'],
    }),
    searchReadAll<AllocationRow>({
      model: 'hr.leave.allocation',
      domain: [
        ['holiday_status_id', '=', BANCO_HORAS_TYPE_ID],
        ['state', '=', 'validate'],
      ],
      fields: ['employee_id', 'number_of_hours_display', 'date_from'],
    }),
    leerNominaOdoo(),
    leerExcepciones(),
    leerPagos(desde, hasta),
    leerHorarios(),
  ]);

  const fechas: string[] = [];
  for (let d = desde; d <= hasta; d = addDaysIso(d, 1)) fechas.push(d);
  const feriados = new Set(quincena.feriados);

  // Fichadas por empleado y por día (fecha argentina del check_in).
  const fichadasPorEmpleado = new Map<number, Map<string, FichadaArg[]>>();
  for (const a of attendance) {
    if (!a.employee_id) continue;
    const f = fichadaDesdeOdoo(a.check_in, a.check_out);
    const porDia = fichadasPorEmpleado.get(a.employee_id[0]) ?? new Map<string, FichadaArg[]>();
    porDia.set(f.entrada.fecha, [...(porDia.get(f.entrada.fecha) ?? []), f]);
    fichadasPorEmpleado.set(a.employee_id[0], porDia);
  }

  // R6: días con horas acreditadas al banco (asignación aprobada con esa fecha) no generan horas extras.
  const bancoDia = new Set<string>();
  for (const a of asignacionesBanco) {
    if (!a.employee_id || !a.date_from) continue;
    const fecha = a.date_from.slice(0, 10);
    if (fecha >= desde && fecha <= hasta) bancoDia.add(`${a.employee_id[0]}|${fecha}`);
  }

  const rows: HorasExtrasRow[] = [];
  for (const e of quincena.rows) {
    // R6: días hábiles con una licencia de día completo aprobada (salvo "Horas extra", que no es tiempo libre).
    const licenciaDia = new Map<string, string>();
    for (const l of e.licencias) {
      if (l.estado !== 'validate' || l.diasEnQuincena === null || l.tipo === TIPO_HORAS_EXTRA) continue;
      for (let d = l.desde > desde ? l.desde : desde; d <= l.hasta && d <= hasta; d = addDaysIso(d, 1)) {
        if (tipoDia(d, new Set()) === 'habil') licenciaDia.set(d, l.tipo);
      }
    }

    const porDia = fichadasPorEmpleado.get(e.id) ?? new Map<string, FichadaArg[]>();
    const diasAlertas: DiaParaAlertas[] = [];
    const dias: HorasExtrasDia[] = fechas.map((fecha) => {
      const fichadas = (porDia.get(fecha) ?? []).sort((a, b) => a.entrada.seg - b.entrada.seg);
      const tipo = tipoDia(fecha, feriados);
      const turno = turnoDelDia(horarios.porEmpleado.get(e.id), fecha);
      const entradaTurno = segundosTurno(turno).entrada;
      const { segundos, error } = tiempoExtraDia(fecha, fichadas, tipo, turno);
      const licencia = licenciaDia.get(fecha) ?? null;
      const banco = bancoDia.has(`${e.id}|${fecha}`);
      const pasaMinimo = cuentaDia(segundos);
      const cuenta = pasaMinimo && !licencia && !banco;
      const salidas = fichadas.map((f) => f.salida?.seg).filter((s): s is number => s !== undefined);
      const salidaSeg = salidas.length ? Math.max(...salidas) : null;
      const entradaSeg = fichadas.length ? fichadas[0]!.entrada.seg : null;
      const tardeSeg = tipo === 'habil' && entradaSeg !== null && entradaSeg > entradaTurno ? entradaSeg - entradaTurno : 0;

      let motivo: string | null = null;
      if (error) motivo = error.detalle;
      else if (fichadas.length > 0 && segundos > 0 && !cuenta) {
        motivo = licencia ? `Licencia (${licencia})` : banco ? 'Horas ya acreditadas al banco' : 'Menos de 30 min';
      } else if (fichadas.length > 0 && segundos === 0 && tipo === 'habil' && salidaSeg !== null) {
        motivo = `Salida antes de las ${turno.salida} (o a las ${turno.salida})`;
      }

      diasAlertas.push({ fecha, tipo, segundos, cuenta, error, tardeSeg, salidaSeg, licencia, fichado: fichadas.length > 0 });
      return {
        fecha,
        tipo,
        entrada: entradaSeg !== null ? hms(entradaSeg) : null,
        salida: salidaSeg !== null ? hms(salidaSeg) : null,
        registros: fichadas.length,
        segundos,
        horas: aHoras(segundos),
        cuenta,
        motivo,
        esError: error !== null,
        tardeMin: Math.round((tardeSeg / 60) * 10) / 10,
      };
    });

    const total = totalQuincena(dias);
    const deNomina = nomina.porEmpleado.get(e.id);
    const tipoLiquidacion = deNomina?.tipoLiquidacion ?? '';
    // Pregunta 65 (abierta): se toma como mensualizado el tipo de liquidación Mensual de la ficha de Odoo.
    const mensualizado = tipoLiquidacion === 'MENSUAL';
    const excepcion = excepciones.porEmpleado.get(e.id) ?? null;
    const { calculado, nota } = aplicarExcepcion(dias, excepcion?.tipo ?? null, mensualizado);
    const ajuste = pagos.porEmpleado.get(e.id) ?? null;
    const pago = aPagar(calculado, ajuste?.aPagar);

    const sinGoceHs = e.porTipo.find((t) => t.tipo === TIPO_SIN_GOCE)?.horas ?? 0;
    const debeHs = round2(e.tardanzaHs + sinGoceHs);
    const debePartes = [
      e.tardanzaHs > 0 ? `llegadas tarde: ${coma(round2(e.tardanzaHs))} h` : null,
      sinGoceHs > 0 ? `permisos sin goce: ${coma(round2(sinGoceHs))} h` : null,
      e.diasSalidaTemprano.length > 0 ? `${e.diasSalidaTemprano.length} salida(s) antes de hora` : null,
    ].filter(Boolean);
    const alertas = alertasPersona({
      dias: diasAlertas,
      excepcion: excepcion?.tipo ?? null,
      debeHs,
      debeDetalle: debePartes.join('; '),
      horasExactas: total.horasExactas,
      calculado,
      aPagar: pago.valor,
    });

    // Una fila por persona con algún día que cuenta, una excepción, un ajuste o un error. Los minutos sueltos después de las
    // 14:18 (días de menos de 30 min) no alcanzan para aparecer.
    const tieneAlgo = total.segundos > 0 || excepcion !== null || ajuste !== null || alertas.some((a) => a.nivel === 'error');
    if (!tieneAlgo) continue;

    rows.push({
      empleadoId: e.id,
      legajo: legajoNumero(e.legajo),
      nombre: e.nombre,
      centroCosto: e.centroCosto ?? '',
      tipoLiquidacion,
      convenio: deNomina?.convenio ?? '',
      mensualizado,
      diasQueCuentan: dias.filter((d) => d.cuenta).length,
      horasExactas: total.horasExactas,
      base: total.base,
      excepcion,
      calculado,
      calculadoNota: nota,
      aPagar: pago.valor,
      origenAPagar: pago.origen,
      ajuste,
      diferencia: round2(pago.valor - calculado),
      alertas,
      dias,
    });
  }

  rows.sort((a, b) => b.aPagar - a.aPagar || b.horasExactas - a.horasExactas || a.nombre.localeCompare(b.nombre, 'es'));
  const errores = rows.reduce((s, r) => s + r.alertas.filter((a) => a.nivel === 'error').length, 0);
  return {
    generatedAt: new Date().toISOString(),
    desde,
    hasta,
    fechas,
    feriados: [...feriados].sort(),
    tablas: { excepciones: excepciones.disponible, pagos: pagos.disponible },
    totales: {
      aPagar: round2(rows.reduce((s, r) => s + r.aPagar, 0)),
      calculado: rows.reduce((s, r) => s + r.calculado, 0),
      horasExactas: round2(rows.reduce((s, r) => s + r.horasExactas, 0)),
      personasConHoras: rows.filter((r) => r.aPagar > 0).length,
      errores,
      avisos: rows.reduce((s, r) => s + r.alertas.filter((a) => a.nivel === 'aviso').length, 0),
    },
    bloqueado: errores > 0,
    rows,
  };
}
