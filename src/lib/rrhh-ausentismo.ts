/**
 * Ausentismo por horas (RRHH > Ausentismo). Sin imports de servidor: lo usan odoo/rrhh-ausentismo.ts, la pantalla y los tests.
 *
 *   ausentismo % = horas ausentes / horas que se podía asistir × 100        (presentismo % = 100 − ausentismo %)
 *
 * Se mide por horas, día por día, para cada persona que ficha:
 *  - Base (horas disponibles): 8,80 hs por día hábil, sin feriados y sin vacaciones (igual que el índice del Tablero central).
 *  - Cuenta como ausente: enfermedad, accidente, maternidad y permisos sin goce (de día completo o por horas), el día hábil sin fichada
 *    ni licencia aprobada, la llegada tarde y la salida antes de las 14:18 que no cubre ninguna licencia.
 *  - NO cuenta: vacaciones (salen de la base), banco de horas, trámites y demás licencias aprobadas. El banco de horas queda afuera a
 *    propósito (criterio de la reunión del 15/12): esas horas se pagan y se devuelven; si cambia el criterio se toca `TIPO_A_MOTIVO`.
 */
import { evaluarDia, TIPO_SIN_GOCE, type LicenciaParcialDia } from './rrhh-jornada';
import { addDaysIso } from './date';

/** Horas que computa RRHH por día trabajado (se ficha 8,30 pero se paga la media hora de descanso). Igual a `HORAS_DIA` de odoo/rrhh-quincena.ts: un test lo verifica. */
export const HORAS_DIA_AUSENTISMO = 8.8;

/**
 * Primer día con fichaje confiable. Noviembre fue de pruebas del kiosco y recién en la 2ª quincena se usó en serio (Mejora Continua, 15/12):
 * antes de esta fecha los días "sin fichada" son falsos, así que no se mide.
 */
export const INICIO_DATOS_CONFIABLES = '2026-11-16';

/**
 * Personas que no se miden en el ausentismo (pedido de RRHH, 22/12/2026), por id de `hr.employee`. Es solo de esta pestaña: siguen apareciendo
 * en Horas, Novedades y demás (por eso no se usa "ignorar" de Administración, que los saca de todo RRHH). Para sumar a alguien, agregar su id.
 */
export const FUERA_DEL_AUSENTISMO: ReadonlyMap<number, string> = new Map([
  [1253, 'Chiappero Nicolas Oscar'],
  [3, 'Coronel Maximiliano Ezequiel'],
]);

export const TIPO_VACACIONES = 'Vacaciones';
export const TIPO_HORAS_EXTRA_AUS = 'Horas extra';

export const MOTIVO_SIN_JUSTIFICAR = 'Falta sin justificar';
export const MOTIVO_TARDE = 'Llegada tarde';
export const MOTIVO_TEMPRANO = 'Salida anticipada';

/** Tipos de ausencia de Odoo que cuentan como ausentismo, con el motivo con que se muestran. Todo lo demás (banco, trámite…) no cuenta. */
export const TIPO_A_MOTIVO: Record<string, string> = {
  'Baja por enfermedad': 'Enfermedad',
  Accidente: 'Accidente',
  'Licencia por maternidad': 'Maternidad',
  [TIPO_SIN_GOCE]: 'Permiso sin goce',
};

/** Una enfermedad de estos días corridos o más es "larga" (confirmado por RRHH, 29/12/2026). */
export const DIAS_ENFERMEDAD_LARGA = 30;
export const MOTIVO_ENFERMEDAD_LARGA = 'Enfermedad larga';

/** Ausencias sobre las que la empresa no puede actuar. Todo el resto es "controlable". */
export const MOTIVOS_INEVITABLES: ReadonlySet<string> = new Set(['Accidente', 'Maternidad', MOTIVO_ENFERMEDAD_LARGA]);
export type GrupoAusencia = 'controlable' | 'inevitable';
export const grupoDeMotivo = (motivo: string): GrupoAusencia => (MOTIVOS_INEVITABLES.has(motivo) ? 'inevitable' : 'controlable');

/** Orden en que se muestran los motivos. */
export const MOTIVOS = ['Enfermedad', MOTIVO_ENFERMEDAD_LARGA, 'Accidente', 'Maternidad', 'Permiso sin goce', MOTIVO_SIN_JUSTIFICAR, MOTIVO_TARDE, MOTIVO_TEMPRANO];

export interface LicenciaAus {
  tipo: string;
  /** ISO. Las de día completo cubren de `desde` a `hasta`; las parciales (por horas o medio día) solo `desde`. */
  desde: string;
  hasta: string;
  completa: boolean;
  /** Horas de una licencia parcial. */
  horas: number;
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
  /** Primer día en que se lo puede evaluar (ver odoo/rrhh-fichaje-base.ts). */
  inicio: string;
  /**
   * Trabaja en el turno de 6:00 a 14:18 (convenio SOIVA o Madereros). Solo a ellos se les cuenta la llegada tarde y la salida anticipada:
   * esas reglas son de ese turno y a la gente de oficina le darían falsos atrasos. Los demás cuentan por licencias y días sin fichar.
   */
  turnoSeis: boolean;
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

/**
 * Tramos de enfermedad de `DIAS_ENFERMEDAD_LARGA` días corridos o más. Las bajas largas se renuevan en varias licencias seguidas: se unen
 * cuando entre una y otra solo hay fines de semana o feriados. Del día 1 al 29 la baja es corta (controlable) aunque ya esté aprobada por más
 * tiempo; al llegar al día 30, todo el tramo pasa a larga, también los días anteriores (RRHH, 29/12/2026). `corte`: último día cerrado.
 */
export function tramosEnfermedadLarga(licencias: LicenciaAus[], feriados: Set<string>, corte: string): { desde: string; hasta: string }[] {
  const tramos: { desde: string; hasta: string }[] = [];
  const bajas = licencias.filter((l) => l.completa && TIPO_A_MOTIVO[l.tipo] === 'Enfermedad').sort((a, b) => a.desde.localeCompare(b.desde));
  for (const l of bajas) {
    const previo = tramos[tramos.length - 1];
    let sigue = false;
    if (previo) {
      let d = addDaysIso(previo.hasta, 1);
      while (d < l.desde && (esFinDeSemanaAus(d) || feriados.has(d))) d = addDaysIso(d, 1);
      sigue = d >= l.desde;
    }
    if (previo && sigue) previo.hasta = l.hasta > previo.hasta ? l.hasta : previo.hasta;
    else tramos.push({ desde: l.desde, hasta: l.hasta });
  }
  return tramos.filter((t) => {
    const dia30 = addDaysIso(t.desde, DIAS_ENFERMEDAD_LARGA - 1);
    return dia30 <= t.hasta && dia30 <= corte;
  });
}

/**
 * Horas disponibles y ausentes de una persona entre `desde` y `hasta` (inclusive; `hasta` es el último día ya cerrado).
 * Devuelve las horas base por día y la lista de ausencias con su motivo. `corte`: hasta qué día se mira si una enfermedad ya llegó a los
 * 30 días (ayer, aunque se esté viendo un mes anterior).
 */
export function evaluarEmpleadoAusentismo(emp: EmpleadoAus, desde: string, hasta: string, corte = hasta): { base: { fecha: string; horas: number }[]; eventos: AusentismoEvento[] } {
  const base: { fecha: string; horas: number }[] = [];
  const eventos: AusentismoEvento[] = [];
  const inicio = emp.inicio > desde ? emp.inicio : desde;

  const largas = tramosEnfermedadLarga(emp.licencias, emp.feriados, corte);
  const completaEn = (d: string) => emp.licencias.find((l) => l.completa && l.desde <= d && d <= l.hasta);
  const parcialesEn = (d: string) => emp.licencias.filter((l) => !l.completa && l.desde === d && l.tipo !== TIPO_HORAS_EXTRA_AUS);

  for (let d = inicio; d <= hasta; d = addDaysIso(d, 1)) {
    if (esFinDeSemanaAus(d) || emp.feriados.has(d)) continue;

    const completa = completaEn(d);
    if (completa?.tipo === TIPO_VACACIONES) continue; // sale de la base

    base.push({ fecha: d, horas: HORAS_DIA_AUSENTISMO });
    let restante = HORAS_DIA_AUSENTISMO;
    const evento = (motivo: string, horas: number, detalle: string) => {
      const h = Math.min(restante, horas);
      if (h <= 0.0001) return;
      restante -= h;
      eventos.push({ fecha: d, empleadoId: emp.id, empleado: emp.nombre, sector: emp.sector, motivo, horas: r2(h), detalle });
    };

    if (completa) {
      const tipo = TIPO_A_MOTIVO[completa.tipo];
      const motivo = tipo === 'Enfermedad' && largas.some((t) => t.desde <= d && d <= t.hasta) ? MOTIVO_ENFERMEDAD_LARGA : tipo;
      if (motivo) evento(motivo, HORAS_DIA_AUSENTISMO, `${completa.tipo} (día completo)`);
      continue;
    }

    const parciales = parcialesEn(d);
    for (const p of parciales) {
      const motivo = TIPO_A_MOTIVO[p.tipo];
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
    const dia = evaluarDia(ficho.entrada, ficho.salida, parcialesDia);
    if (dia.descontarHs > 0) evento(MOTIVO_TARDE, dia.descontarHs, `Llegó ${Math.round(dia.descontarHs * 60)} min tarde sin licencia que lo cubra`);
    if (dia.salidaTempranoHs > 0) evento(MOTIVO_TEMPRANO, dia.salidaTempranoHs, `Se fue ${Math.round(dia.salidaTempranoHs * 60)} min antes de las 14:18 sin licencia`);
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
