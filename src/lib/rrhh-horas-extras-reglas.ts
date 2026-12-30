/**
 * Reglas de la pestaña RRHH > Horas extras (plan `docs/Plan_tab_horas_extras_para_Facu.md`, pedido de RRHH
 * `docs/Modulo_horas_extras_Juan_para_Facu.md`, 01/12/2026). Funciones puras, sin imports de servidor: las usan
 * `odoo/rrhh-horas-extras.ts` y los tests.
 *
 * Es un cálculo APARTE del de `rrhh-horas-extra.ts` (`extraRedondeadaHs`), que siguen usando Novedades, el historial y la
 * quincena con su criterio de siempre (cuarto de hora por día, mínimo con lo fichado). No se tocan entre sí.
 *
 * Todo se cuenta en segundos enteros y recién al final se pasa a horas: así los bordes (30:00 justos, x,5 h) no dependen
 * de la coma flotante. Las horas son de Argentina (UTC−3, sin horario de verano).
 */

import { horaDelDiaHs, type Turno } from './rrhh-horas-extra';

/** Entrada y salida del turno de una persona, en segundos (ver rrhh-horario.ts). */
export const segundosTurno = (t: Turno) => ({ entrada: Math.round(horaDelDiaHs(t.entrada) * 3600), cierre: Math.round(horaDelDiaHs(t.salida) * 3600) });

/** Cierre del turno (14:18 hora argentina), en segundos desde la medianoche. R1: el tiempo extra de un día hábil se cuenta desde acá. */
export const CIERRE_SEG = 14 * 3600 + 18 * 60;
/** Entrada del turno (6:00). Para las llegadas tarde (aviso) y, si se activa, para los sábados (pregunta 66). */
export const ENTRADA_SEG = 6 * 3600;
/** R3: un día cuenta si tiene 30 min o más de tiempo extra (el Excel usa `>=`, columna AI). */
export const MINIMO_DIA_SEG = 30 * 60;
/**
 * Pregunta 66 (abierta): ¿los sábados, domingos y feriados se cuentan desde la entrada real o desde las 6:00? La hoja
 * SABADOS del Excel toma las 6:00 fijas; PRUEBA - SABADOS, la entrada real. Mientras RRHH no conteste se cuenta desde la
 * entrada real (R2: "todo el tiempo trabajado"). Con `true`, lo fichado antes de las 6:00 no suma.
 */
export const FINDE_DESDE_LAS_6 = false;

const OFFSET_ARG_S = 3 * 3600;

export type TipoDia = 'habil' | 'sabado' | 'domingo' | 'feriado';
export type ExcepcionTipo = 'no_cobra' | 'solo_sabados';
export type AlertaNivel = 'error' | 'aviso';
export type AlertaCodigo =
  | 'sin_salida'
  | 'salida_cargada_finde'
  | 'cruza_dias'
  | 'debe_horas'
  | 'tarde_y_extra'
  | 'excepcion_con_horas'
  | 'licencia_y_fichada'
  | 'ajuste_mayor';

export interface Alerta {
  codigo: AlertaCodigo;
  nivel: AlertaNivel;
  detalle: string;
}

/** Una fichada ya pasada a hora argentina: fecha y segundos desde la medianoche. `salida` null = sin check_out. */
export interface FichadaArg {
  entrada: { fecha: string; seg: number };
  salida: { fecha: string; seg: number } | null;
}

/** Datetime de Odoo en UTC ("YYYY-MM-DD HH:MM:SS") -> fecha y segundos del día en Argentina. */
export function aHoraArgentina(utc: string): { fecha: string; seg: number } {
  const d = new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - OFFSET_ARG_S * 1000);
  return { fecha: d.toISOString().slice(0, 10), seg: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() };
}

/** Un registro de `hr.attendance` (UTC) en hora argentina. El día de la fichada es la fecha argentina del check_in. */
export function fichadaDesdeOdoo(checkIn: string, checkOut: string | null | false): FichadaArg {
  return { entrada: aHoraArgentina(checkIn), salida: checkOut ? aHoraArgentina(checkOut) : null };
}

/** Segundos -> "HH:MM:SS". */
export function hms(seg: number): string {
  const s = Math.max(0, Math.round(seg));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Segundos -> horas con 4 decimales (para mostrar y comparar con el Excel; las cuentas se hacen en segundos). */
export const aHoras = (seg: number) => Math.round((seg / 3600) * 10000) / 10000;

/** B.1. Feriado = `resource.calendar.leaves` global del calendario de la empresa. El feriado gana sobre sábado y domingo. */
export function tipoDia(fecha: string, feriados: ReadonlySet<string>): TipoDia {
  if (feriados.has(fecha)) return 'feriado';
  const [y, m, d] = fecha.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  if (dow === 6) return 'sabado';
  if (dow === 0) return 'domingo';
  return 'habil';
}

export interface TiempoExtraDia {
  segundos: number;
  /** Error que deja el día en 0 (sin salida, salida cargada en fin de semana, fichada que cruza de día). */
  error: Alerta | null;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * B.2. Tiempo extra de un día, con todos los registros de ese día.
 *  - Hábil (R1): `max(0, última salida − 14:18)` (o la salida de su `turno`, si tiene otro horario cargado). Llegar antes no suma. NO se descuenta la llegada tarde (se avisa aparte).
 *  - Sábado, domingo o feriado (R2): la suma de los tramos `salida − entrada` (ver `FINDE_DESDE_LAS_6`).
 *  - Un registro sin salida, o que cierra en otra fecha: el día da 0 con error.
 *  - Sábado, domingo o feriado con una salida a las 14:18:00 exactas: 0 con error que bloquea (pregunta 67: no parece
 *    fichada real; en la 1Q nov el sábado 07/11 tenía seis así).
 */
export function tiempoExtraDia(fecha: string, fichadas: FichadaArg[], tipo: TipoDia, turno?: Turno): TiempoExtraDia {
  if (fichadas.length === 0) return { segundos: 0, error: null };
  if (fichadas.some((f) => f.salida === null)) {
    return { segundos: 0, error: { codigo: 'sin_salida', nivel: 'error', detalle: `Fichada sin salida el ${ddmm(fecha)}. Cargala en Horas antes de liquidar.` } };
  }
  const cruza = fichadas.find((f) => f.salida!.fecha !== f.entrada.fecha);
  if (cruza) {
    return { segundos: 0, error: { codigo: 'cruza_dias', nivel: 'error', detalle: `La fichada del ${ddmm(fecha)} cierra el ${ddmm(cruza.salida!.fecha)}.` } };
  }
  if (tipo === 'habil') {
    const ultima = Math.max(...fichadas.map((f) => f.salida!.seg));
    return { segundos: Math.max(0, ultima - (turno ? segundosTurno(turno).cierre : CIERRE_SEG)), error: null };
  }
  if (fichadas.some((f) => f.salida!.seg === CIERRE_SEG)) {
    const nombre = tipo === 'sabado' ? 'del sábado' : tipo === 'domingo' ? 'del domingo' : 'del feriado';
    return {
      segundos: 0,
      error: { codigo: 'salida_cargada_finde', nivel: 'error', detalle: `La salida ${nombre} ${ddmm(fecha)} figura 14:18:00 exacto: no parece fichada real.` },
    };
  }
  const segundos = fichadas.reduce((s, f) => {
    const desde = FINDE_DESDE_LAS_6 ? Math.max(f.entrada.seg, ENTRADA_SEG) : f.entrada.seg;
    return s + Math.max(0, f.salida!.seg - desde);
  }, 0);
  return { segundos, error: null };
}

/** B.3 (R3). Un día que no llega a 30 min no suma nada; uno que llega suma todo, no solo lo que pasa de 30 min. */
export function cuentaDia(segundos: number): boolean {
  return segundos >= MINIMO_DIA_SEG;
}

/**
 * R4 (definición de RRHH del 07/12): el total de la quincena se TRUNCA a la hora entera (10,82 → 10; 12,5 → 12). Antes se redondeaba
 * a la más cercana (desde la media hora subía) y RRHH corregía a mano; los casos puntuales se siguen ajustando en "a pagar".
 * En segundos, sin coma flotante. Con 3 min de tolerancia (RRHH, 16/12): si al total le faltan 3 min o menos para la hora, cuenta.
 */
export const TOLERANCIA_HORA_SEG = 3 * 60;
export function truncarHoras(segundos: number): number {
  return Math.floor((segundos + TOLERANCIA_HORA_SEG) / 3600);
}

export interface DiaParaTotal {
  tipo: TipoDia;
  segundos: number;
  cuenta: boolean;
}

/** B.4 (R4). Suma de los días que cuentan y su total truncado a la hora. */
export function totalQuincena(dias: DiaParaTotal[]): { segundos: number; horasExactas: number; base: number } {
  const segundos = dias.filter((d) => d.cuenta).reduce((s, d) => s + d.segundos, 0);
  return { segundos, horasExactas: aHoras(segundos), base: truncarHoras(segundos) };
}

export interface ResultadoExcepcion {
  calculado: number;
  /** Por qué el calculado no es la base (null si es igual). */
  nota: string | null;
}

/**
 * B.5. La base después de las excepciones del legajo:
 *  - mensualizado (tipo de liquidación Mensual en Odoo): 0, no se edita la excepción (pregunta 65 abierta para 640, 701 y 744);
 *  - `no_cobra`: 0;
 *  - `solo_sabados`: se suman solo los sábados, domingos y feriados que cuentan y se trunca igual que la base.
 */
export function aplicarExcepcion(dias: DiaParaTotal[], excepcion: ExcepcionTipo | null, mensualizado: boolean): ResultadoExcepcion {
  const base = totalQuincena(dias).base;
  if (mensualizado) return { calculado: 0, nota: 'Mensualizado: no cobra horas extras.' };
  if (excepcion === 'no_cobra') return { calculado: 0, nota: 'Excepción del legajo: no cobra horas extras.' };
  if (excepcion === 'solo_sabados') {
    const calculado = totalQuincena(dias.filter((d) => d.tipo !== 'habil')).base;
    return { calculado, nota: calculado === base ? null : 'Excepción del legajo: solo se pagan sábados, domingos y feriados.' };
  }
  return { calculado: base, nota: null };
}

/** B.6. Lo que se liquida: el ajuste de RRHH si lo hay; si no, el calculado. */
export function aPagar(calculado: number, ajuste: number | null | undefined): { valor: number; origen: 'calculo' | 'persona' } {
  return ajuste === null || ajuste === undefined ? { valor: calculado, origen: 'calculo' } : { valor: ajuste, origen: 'persona' };
}

export interface DiaParaAlertas extends DiaParaTotal {
  fecha: string;
  error: Alerta | null;
  /** Segundos que llegó tarde (después de las 6:00) en un día hábil. */
  tardeSeg: number;
  /** Última salida del día (segundos), para el texto del aviso. */
  salidaSeg: number | null;
  /** Tipo de la licencia de día completo aprobada de ese día, si la hay (R6). */
  licencia: string | null;
  fichado: boolean;
}

export interface DatosAlertas {
  dias: DiaParaAlertas[];
  excepcion: ExcepcionTipo | null;
  /** Horas que debe la persona en la quincena (llegadas tarde + permisos sin goce), de `getRrhhQuincena`. */
  debeHs: number;
  /** Texto de qué debe ("llegadas tarde: 0,4 h; 2 salidas antes de hora"). */
  debeDetalle: string;
  horasExactas: number;
  calculado: number;
  aPagar: number;
}

const coma = (n: number, dec = 2) => (Math.round(n * 10 ** dec) / 10 ** dec).toLocaleString('es-AR', { maximumFractionDigits: dec });
const hhmm = (seg: number) => hms(seg).slice(0, 5);

/** B.7. Errores (bloquean el pase a la Planilla) y avisos de una persona en la quincena. */
export function alertasPersona(d: DatosAlertas): Alerta[] {
  const out: Alerta[] = [];
  for (const dia of d.dias) if (dia.error) out.push(dia.error);

  if (d.debeHs > 0 && d.horasExactas > 0) {
    out.push({
      codigo: 'debe_horas',
      nivel: 'aviso',
      detalle: `Debe ${coma(d.debeHs)} h en la quincena (${d.debeDetalle}). No se descontaron de las horas extras: revisá a pagar.`,
    });
  }
  for (const dia of d.dias) {
    if (dia.tipo === 'habil' && dia.cuenta && dia.tardeSeg > 0 && dia.salidaSeg !== null) {
      out.push({
        codigo: 'tarde_y_extra',
        nivel: 'aviso',
        detalle: `El ${ddmm(dia.fecha)} llegó ${coma(dia.tardeSeg / 60, 1)} min tarde y se quedó hasta las ${hhmm(dia.salidaSeg)}.`,
      });
    }
  }
  if (d.excepcion === 'no_cobra') {
    const hs = aHoras(d.dias.filter((x) => x.cuenta).reduce((s, x) => s + x.segundos, 0));
    if (hs > 0) {
      out.push({
        codigo: 'excepcion_con_horas',
        nivel: 'aviso',
        detalle: `No cobra horas extras y tiene ${coma(hs)} h fichadas de más. Se descartan salvo que las acredites al banco.`,
      });
    }
  } else if (d.excepcion === 'solo_sabados') {
    const hs = aHoras(d.dias.filter((x) => x.cuenta && x.tipo === 'habil').reduce((s, x) => s + x.segundos, 0));
    if (hs > 0) {
      out.push({
        codigo: 'excepcion_con_horas',
        nivel: 'aviso',
        detalle: `Cobra solo sábados y tiene ${coma(hs)} h de más en días hábiles. Se descartan salvo que las acredites al banco.`,
      });
    }
  }
  for (const dia of d.dias) {
    if (dia.licencia && dia.fichado) {
      out.push({ codigo: 'licencia_y_fichada', nivel: 'aviso', detalle: `Tiene licencia (${dia.licencia}) el ${ddmm(dia.fecha)} y fichó.` });
    }
  }
  if (d.aPagar > d.calculado) {
    out.push({ codigo: 'ajuste_mayor', nivel: 'aviso', detalle: `A pagar (${coma(d.aPagar, 1)}) es mayor que el cálculo (${d.calculado}).` });
  }
  return out;
}

/** La quincena anterior a la que empieza en `desde` (1–15 o 16–fin de mes). */
export function quincenaAnterior(desde: string): { desde: string; hasta: string } {
  const [y, m, d] = desde.split('-').map(Number) as [number, number, number];
  const mm = (n: number) => String(n).padStart(2, '0');
  if (d >= 16) return { desde: `${y}-${mm(m)}-01`, hasta: `${y}-${mm(m)}-15` };
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const ultimo = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return { desde: `${py}-${mm(pm)}-16`, hasta: `${py}-${mm(pm)}-${mm(ultimo)}` };
}
