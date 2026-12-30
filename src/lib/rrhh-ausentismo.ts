/**
 * Ausentismo por horas (RRHH > Ausentismo). Sin imports de servidor: lo usan odoo/rrhh-ausentismo.ts, la pantalla y los tests.
 *
 *   ausentismo % = horas ausentes / horas que se podía asistir × 100        (presentismo % = 100 − ausentismo %)
 *
 * Se mide por horas, día por día, para todos los empleados de Frontera Living (definición de RRHH, reunión del 29/12/2026):
 *  - Base (horas disponibles): días hábiles sin feriados × 8,30 hs × empleados. Las vacaciones NO se restan: quien está de vacaciones suma
 *    horas disponibles y no suma ausencia. Quien no se controla por fichada (dueños, gerentes, viajantes) también suma, con ausencia cero.
 *  - Cuenta como ausente: enfermedad, accidente, maternidad y permisos sin goce (de día completo o por horas), el día hábil sin fichada
 *    ni licencia aprobada, la llegada tarde y la salida antes de las 14:18 (o de su horario, si tiene otro cargado) que no cubre ninguna licencia.
 *  - NO cuenta: vacaciones, banco de horas, trámites y demás licencias aprobadas. El banco de horas queda afuera a
 *    propósito (criterio de la reunión del 15/12): esas horas se pagan y se devuelven; si cambia el criterio se toca `TIPO_A_MOTIVO`.
 */
import { evaluarDia, TIPO_SIN_GOCE, type LicenciaParcialDia } from './rrhh-jornada';
import { turnoDelDia, type HorarioCargado } from './rrhh-horario';
import { addDaysIso } from './date';

/** Jornada de 6:00 a 14:18, la misma que usa Odoo para las licencias. No es `HORAS_DIA` (8,80) de la liquidación, que suma la media hora paga de descanso. */
export const HORAS_DIA_AUSENTISMO = 8.3;

/**
 * Primer día con fichaje confiable. Noviembre fue de pruebas del kiosco y recién en la 2ª quincena se usó en serio (Mejora Continua, 15/12):
 * antes de esta fecha los días "sin fichada" son falsos, así que no se mide.
 */
export const INICIO_DATOS_CONFIABLES = '2026-11-16';

/**
 * Personas que cuentan con jornada perfecta aunque fichen: suman horas disponibles y nunca ausencia (RRHH, 29/12/2026), por id de
 * `hr.employee`. Se agregan a quienes están en "ignorar" en Administración (dueños, viajantes) y a quienes no fichan, que van igual.
 */
export const JORNADA_PERFECTA: ReadonlyMap<number, string> = new Map([
  [1253, 'Chiappero Nicolas Oscar'],
  [3, 'Coronel Maximiliano Ezequiel'],
]);

export const TIPO_HORAS_EXTRA_AUS = 'Horas extra';

export const MOTIVO_SIN_JUSTIFICAR = 'Falta sin justificar';
export const MOTIVO_TARDE = 'Llegada tarde';
export const MOTIVO_TEMPRANO = 'Salida anticipada';

/** Tipos de ausencia de Odoo que cuentan como ausentismo, con el motivo con que se muestran. Todo lo demás (banco, trámite…) no cuenta. */
export const TIPO_A_MOTIVO: Record<string, string> = {
  'Baja por enfermedad': 'Enfermedad',
  Accidente: 'Accidente de trabajo',
  'Licencia por maternidad': 'Maternidad',
  [TIPO_SIN_GOCE]: 'Permiso sin goce',
};

/** Una enfermedad de estos días corridos o más es "larga" (confirmado por RRHH, 29/12/2026). */
export const DIAS_ENFERMEDAD_LARGA = 30;
export const MOTIVO_ENFERMEDAD_LARGA = 'Enfermedad larga';
export const MOTIVO_ENFERMEDAD_GRAVE = 'Enfermedad grave';
export const MOTIVO_IN_ITINERE = 'Accidente in itinere';

/**
 * Odoo no tiene un tipo para estos dos casos: se reconocen por la descripción que RRHH escribe en la licencia. "In itinere" vale en una
 * licencia de accidente o de enfermedad; fractura, quebradura, operación o cirugía, accidente de tránsito o "grave", en una de enfermedad (RRHH, 29/12/2026).
 */
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const esInItinere = (l: LicenciaAus) => (l.tipo === 'Accidente' || l.tipo === 'Baja por enfermedad') && /\bin\s*itinere\b/.test(sinAcentos(l.descripcion ?? ''));
const esGrave = (l: LicenciaAus) => l.tipo === 'Baja por enfermedad' && /fractur|quebradur|\bgrave|\boperaci|\boperad[oa]\b|cirug|quirurg|accidente de transito/.test(sinAcentos(l.descripcion ?? ''));

/**
 * Ausencias sobre las que la empresa no puede actuar. Todo el resto es "controlable".
 * El accidente de trabajo también es inevitable (definido el 29/12/2026).
 */
export const MOTIVOS_INEVITABLES: ReadonlySet<string> = new Set(['Accidente de trabajo', MOTIVO_IN_ITINERE, 'Maternidad', MOTIVO_ENFERMEDAD_LARGA, MOTIVO_ENFERMEDAD_GRAVE]);
export type GrupoAusencia = 'controlable' | 'inevitable';
export const grupoDeMotivo = (motivo: string): GrupoAusencia => (MOTIVOS_INEVITABLES.has(motivo) ? 'inevitable' : 'controlable');

/** Orden en que se muestran los motivos. */
export const MOTIVOS = ['Enfermedad', MOTIVO_ENFERMEDAD_LARGA, MOTIVO_ENFERMEDAD_GRAVE, 'Accidente de trabajo', MOTIVO_IN_ITINERE, 'Maternidad', 'Permiso sin goce', MOTIVO_SIN_JUSTIFICAR, MOTIVO_TARDE, MOTIVO_TEMPRANO];

export interface LicenciaAus {
  tipo: string;
  /** ISO. Las de día completo cubren de `desde` a `hasta`; las parciales (por horas o medio día) solo `desde`. */
  desde: string;
  hasta: string;
  completa: boolean;
  /** Horas de una licencia parcial. */
  horas: number;
  /** Lo que RRHH escribió en la licencia. Solo se usa para reconocer el motivo: no se muestra en la pantalla. */
  descripcion?: string;
}

export interface DiaFichado {
  /** Primera entrada y última salida del día: "HH:MM" argentinas o datetime UTC de Odoo. */
  entrada: string | null;
  salida: string | null;
}

export interface EmpleadoAus {
  id: number;
  nombre: string;
  sector: string;
  /** Fecha de ingreso ('' si no está cargada): desde ahí suma horas disponibles. */
  ingreso: string;
  /** Primer día en que se le pueden contar ausencias (ver odoo/rrhh-fichaje-base.ts). null: jornada perfecta, nunca suma ausencia. */
  inicio: string | null;
  /**
   * Trabaja en el turno de 6:00 a 14:18 (convenio SOIVA o Madereros). Solo a ellos se les cuenta la llegada tarde y la salida anticipada:
   * esas reglas son de ese turno y a la gente de oficina le darían falsos atrasos. Los demás cuentan por licencias y días sin fichar.
   */
  turnoSeis: boolean;
  /** Horarios distintos al de 6:00 a 14:18 cargados en RRHH > Administración. */
  horarios?: HorarioCargado[];
  feriados: Set<string>;
  /** Solo licencias aprobadas. */
  licencias: LicenciaAus[];
  fichadas: Map<string, DiaFichado>;
}

export interface AusentismoEvento {
  fecha: string;
  empleadoId: number;
  empleado: string;
  sector: string;
  motivo: string;
  horas: number;
  detalle: string;
}

export interface BaseDia {
  fecha: string;
  sector: string;
  horas: number;
  /** Cantidad de personas evaluadas ese día en ese sector. */
  personas: number;
}

export function esFinDeSemanaAus(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return dow === 0 || dow === 6;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface TramoEnfermedad {
  desde: string;
  hasta: string;
  /** Alguna de sus licencias es grave: lo es todo el tramo (una fractura se renueva como "operación", "control"…). */
  grave: boolean;
}

/** Enfermedades de día completo. Las bajas se renuevan en varias licencias seguidas: se unen cuando en el medio solo hay fines de semana o feriados. */
export function tramosEnfermedad(licencias: LicenciaAus[], feriados: Set<string>): TramoEnfermedad[] {
  const tramos: TramoEnfermedad[] = [];
  const bajas = licencias.filter((l) => l.completa && l.tipo === 'Baja por enfermedad' && !esInItinere(l)).sort((a, b) => a.desde.localeCompare(b.desde));
  for (const l of bajas) {
    const previo = tramos[tramos.length - 1];
    let sigue = false;
    if (previo) {
      let d = addDaysIso(previo.hasta, 1);
      while (d < l.desde && (esFinDeSemanaAus(d) || feriados.has(d))) d = addDaysIso(d, 1);
      sigue = d >= l.desde;
    }
    if (previo && sigue) {
      previo.hasta = l.hasta > previo.hasta ? l.hasta : previo.hasta;
      previo.grave ||= esGrave(l);
    } else tramos.push({ desde: l.desde, hasta: l.hasta, grave: esGrave(l) });
  }
  return tramos;
}

/**
 * Si el tramo llegó a `DIAS_ENFERMEDAD_LARGA` días corridos. Del día 1 al 29 la baja es corta (controlable) aunque ya esté aprobada por más
 * tiempo; al llegar al día 30, todo el tramo pasa a larga, también los días anteriores (RRHH, 29/12/2026). `corte`: último día cerrado.
 */
export function esTramoLargo(t: Pick<TramoEnfermedad, 'desde' | 'hasta'>, corte: string): boolean {
  const dia30 = addDaysIso(t.desde, DIAS_ENFERMEDAD_LARGA - 1);
  return dia30 <= t.hasta && dia30 <= corte;
}

/**
 * Horas disponibles y ausentes de una persona entre `desde` y `hasta` (inclusive; `hasta` es el último día ya cerrado).
 * Devuelve las horas base por día y la lista de ausencias con su motivo. `corte`: hasta qué día se mira si una enfermedad ya llegó a los
 * 30 días (ayer, aunque se esté viendo un mes anterior).
 */
export function evaluarEmpleadoAusentismo(emp: EmpleadoAus, desde: string, hasta: string, corte = hasta): { base: { fecha: string; horas: number }[]; eventos: AusentismoEvento[] } {
  const base: { fecha: string; horas: number }[] = [];
  const eventos: AusentismoEvento[] = [];
  const primero = emp.ingreso > desde ? emp.ingreso : desde;

  const tramos = tramosEnfermedad(emp.licencias, emp.feriados);
  const motivoDe = (l: LicenciaAus, d: string): string | undefined => {
    if (esInItinere(l)) return MOTIVO_IN_ITINERE;
    const motivo = TIPO_A_MOTIVO[l.tipo];
    if (motivo !== 'Enfermedad') return motivo;
    const tramo = l.completa ? tramos.find((t) => t.desde <= d && d <= t.hasta) : undefined;
    if (esGrave(l) || tramo?.grave) return MOTIVO_ENFERMEDAD_GRAVE;
    return tramo && esTramoLargo(tramo, corte) ? MOTIVO_ENFERMEDAD_LARGA : motivo;
  };
  const completaEn = (d: string) => emp.licencias.find((l) => l.completa && l.desde <= d && d <= l.hasta);
  const parcialesEn = (d: string) => emp.licencias.filter((l) => !l.completa && l.desde === d && l.tipo !== TIPO_HORAS_EXTRA_AUS);

  for (let d = primero; d <= hasta; d = addDaysIso(d, 1)) {
    if (esFinDeSemanaAus(d) || emp.feriados.has(d)) continue;

    base.push({ fecha: d, horas: HORAS_DIA_AUSENTISMO });
    if (emp.inicio === null || d < emp.inicio) continue;

    const completa = completaEn(d);
    let restante = HORAS_DIA_AUSENTISMO;
    const evento = (motivo: string, horas: number, detalle: string) => {
      const h = Math.min(restante, horas);
      if (h <= 0.0001) return;
      restante -= h;
      eventos.push({ fecha: d, empleadoId: emp.id, empleado: emp.nombre, sector: emp.sector, motivo, horas: r2(h), detalle });
    };

    if (completa) {
      const motivo = motivoDe(completa, d);
      if (motivo) evento(motivo, HORAS_DIA_AUSENTISMO, `${completa.tipo} (día completo)`);
      continue;
    }

    const parciales = parcialesEn(d);
    for (const p of parciales) {
      const motivo = motivoDe(p, d);
      if (motivo) evento(motivo, p.horas, `${p.tipo} (${r2(p.horas)} hs)`);
    }

    const ficho = emp.fichadas.get(d);
    if (!ficho) {
      const cubiertas = parciales.reduce((s, p) => s + p.horas, 0);
      const resto = HORAS_DIA_AUSENTISMO - cubiertas;
      evento(MOTIVO_SIN_JUSTIFICAR, resto, cubiertas > 0 ? `Sin fichada; el resto del día tras ${r2(cubiertas)} hs de licencia` : 'Sin fichada ni licencia aprobada');
      continue;
    }

    if (!emp.turnoSeis) continue;
    const parcialesDia: LicenciaParcialDia[] = parciales.map((p) => ({ tipo: p.tipo, horas: p.horas }));
    const turno = turnoDelDia(emp.horarios, d);
    const dia = evaluarDia(ficho.entrada, ficho.salida, parcialesDia, turno);
    if (dia.descontarHs > 0) evento(MOTIVO_TARDE, dia.descontarHs, `Llegó ${Math.round(dia.descontarHs * 60)} min tarde sin licencia que lo cubra`);
    if (dia.salidaTempranoHs > 0) evento(MOTIVO_TEMPRANO, dia.salidaTempranoHs, `Se fue ${Math.round(dia.salidaTempranoHs * 60)} min antes de las ${turno.salida} sin licencia`);
  }
  return { base, eventos };
}

export interface ResumenAus {
  baseHs: number;
  ausentesHs: number;
  /** 0–1, o null si no hay horas base. */
  ausentismo: number | null;
}

/** Suma las horas base y las ausentes de lo que cae entre `desde` y `hasta` (inclusive). `sector`: solo ese sector. */
export function resumirAusentismo(
  base: Pick<BaseDia, 'fecha' | 'sector' | 'horas'>[],
  eventos: Pick<AusentismoEvento, 'fecha' | 'sector' | 'horas'>[],
  desde: string,
  hasta: string,
  sector?: string
): ResumenAus {
  const ok = (f: string, s: string) => f >= desde && f <= hasta && (!sector || s === sector);
  const baseHs = base.filter((b) => ok(b.fecha, b.sector)).reduce((s, b) => s + b.horas, 0);
  const ausentesHs = eventos.filter((e) => ok(e.fecha, e.sector)).reduce((s, e) => s + e.horas, 0);
  return { baseHs: r2(baseHs), ausentesHs: r2(ausentesHs), ausentismo: baseHs > 0 ? ausentesHs / baseHs : null };
}

export type SemaforoAus = 'green' | 'yellow' | 'red';

/**
 * Semáforo del ausentismo (Gastón, 29/12/2026): menos de 4% verde, de 4% a 5% amarillo, más de 5% rojo.
 * Se compara redondeado a un decimal, como se lee: un "4,0%" nunca queda en verde. `v` va de 0 a 1.
 */
export function semaforoAusentismo(v: number): SemaforoAus {
  const pct = Math.round(v * 1000) / 10;
  return pct < 4 ? 'green' : pct <= 5 ? 'yellow' : 'red';
}

/** Clase de color del texto para cada estado del semáforo: la misma en Ausentismo, Resumen y Horas. */
export const TONO_AUSENTISMO: Record<SemaforoAus, string> = {
  green: 'text-[rgb(var(--status-green))]',
  yellow: 'text-[rgb(var(--status-yellow))]',
  red: 'text-[rgb(var(--status-red))]',
};

export interface RepartoAus {
  baseHs: number;
  controlableHs: number;
  inevitableHs: number;
}

/** Horas disponibles y ausentes por categoría entre `desde` y `hasta`. Varios repartos se suman para acumular (ponderado por horas). */
export function repartirAusentismo(
  base: Pick<BaseDia, 'fecha' | 'sector' | 'horas'>[],
  eventos: Pick<AusentismoEvento, 'fecha' | 'sector' | 'horas' | 'motivo'>[],
  desde: string,
  hasta: string,
  sector?: string
): RepartoAus {
  const horas = (g: GrupoAusencia) => resumirAusentismo(base, eventos.filter((e) => grupoDeMotivo(e.motivo) === g), desde, hasta, sector).ausentesHs;
  return { baseHs: resumirAusentismo(base, [], desde, hasta, sector).baseHs, controlableHs: horas('controlable'), inevitableHs: horas('inevitable') };
}

export function sumarRepartos(repartos: RepartoAus[]): RepartoAus {
  return repartos.reduce(
    (a, r) => ({ baseHs: a.baseHs + r.baseHs, controlableHs: a.controlableHs + r.controlableHs, inevitableHs: a.inevitableHs + r.inevitableHs }),
    { baseHs: 0, controlableHs: 0, inevitableHs: 0 }
  );
}
