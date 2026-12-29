/**
 * Índice de rotación de personal, con la definición de RRHH (Juan, 24/12/2026: docs/indice-rotacion-para-facu.md). Funciones puras, sin Odoo.
 * Los 4 dueños tienen fecha de alta en 01/2025, pero en el histórico cuentan desde 01/2023 por decisión de Gastón (29/12/2026).
 *
 *   dotación final    = dotación inicial + altas − bajas
 *   dotación promedio = (dotación inicial + dotación final) / 2
 *   bajas para índice = bajas − jubilaciones − pases de pasante a efectivo
 *   índice del mes    = bajas para índice / dotación promedio × 100
 *   índice acumulado  = bajas para índice de enero al mes / promedio de las dotaciones promedio de esos meses × 100
 *
 * La dotación inicial es la del cierre del mes anterior: quien entra el día 1 cuenta como alta, no como inicio.
 */

/** Hasta este mes manda el histórico fijo que pasa RRHH; desde el siguiente se calcula siempre desde Odoo. */
export const ULTIMO_MES_HISTORICO = '2026-12';

export const MOTIVOS_BAJA = ['Voluntaria', 'Período de prueba', 'Despido', 'Acuerdo de partes', 'Fin de pasantía', 'Otras', 'Jubilación', 'Pase a efectivo'] as const;
export type MotivoBaja = (typeof MOTIVOS_BAJA)[number];
/** Se muestran pero no cuentan en el índice. */
export const MOTIVOS_FUERA_DEL_INDICE: readonly MotivoBaja[] = ['Jubilación', 'Pase a efectivo'];

export interface EmpleadoRotacion {
  id: number;
  nombre: string;
  sector: string;
  ingreso: string | null;
  egreso: string | null;
  motivo: MotivoBaja | null;
}

/** Mes tal como lo pasa RRHH (src/data/rrhh-rotacion-historico.json). */
export interface MesHistorico {
  mes: string;
  dotInicio: number;
  altas: number;
  bajas: number;
  dotFin: number;
  motivos?: Partial<Record<MotivoBaja, number>>;
}

export interface MesRotacion extends MesHistorico {
  motivos: Partial<Record<MotivoBaja, number>>;
  /** Bajas sin jubilaciones ni pases a efectivo. */
  bajasIndice: number;
  promedio: number;
  indice: number;
  /** rrhh = dato fijo de RRHH; odoo = calculado. */
  fuente: 'rrhh' | 'odoo';
  enCurso: boolean;
}

export function motivoBaja(odoo: string): MotivoBaja {
  const s = odoo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Va primero: "Renuncia por jubilación" es una jubilación.
  if (s.includes('jubilac')) return 'Jubilación';
  if (s.includes('efectivo')) return 'Pase a efectivo';
  if (s.includes('pasant')) return 'Fin de pasantía';
  if (s.includes('renuncia') || s.includes('abandono')) return 'Voluntaria';
  if (s.includes('prueba')) return 'Período de prueba';
  if (s.includes('acuerdo')) return 'Acuerdo de partes';
  if (s.includes('despido')) return 'Despido';
  return 'Otras';
}

const finDeMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
const indice = (bajas: number, promedio: number) => (promedio > 0 ? (bajas / promedio) * 100 : 0);

/** Un mes calculado con los legajos. En el mes en curso cuenta hasta `hoy`. */
export function mesDesdeLegajos(emps: EmpleadoRotacion[], mes: string, hoy: string): MesHistorico {
  const inicio = `${mes}-01`;
  const cierre = finDeMes(mes);
  const fin = cierre < hoy ? cierre : hoy;
  const enMes = (d: string | null) => d !== null && d >= inicio && d <= fin;
  const bajas = emps.filter((e) => enMes(e.egreso));
  const altas = emps.filter((e) => enMes(e.ingreso)).length;
  // Sin fecha de ingreso se asume que ya estaba.
  const dotInicio = emps.filter((e) => (!e.ingreso || e.ingreso < inicio) && (!e.egreso || e.egreso >= inicio)).length;
  const motivos: Partial<Record<MotivoBaja, number>> = {};
  for (const b of bajas) motivos[b.motivo ?? 'Otras'] = (motivos[b.motivo ?? 'Otras'] ?? 0) + 1;
  return { mes, dotInicio, altas, bajas: bajas.length, dotFin: dotInicio + altas - bajas.length, motivos };
}

/** Enero a diciembre del año: null en los meses sin dato o que no empezaron. */
export function serieRotacion(anio: number, hoy: string, emps: EmpleadoRotacion[], historico: MesHistorico[]): (MesRotacion | null)[] {
  return Array.from({ length: 12 }, (_, i) => {
    const mes = `${anio}-${String(i + 1).padStart(2, '0')}`;
    if (mes > hoy.slice(0, 7)) return null;
    const fijo = mes <= ULTIMO_MES_HISTORICO ? historico.find((h) => h.mes === mes) : undefined;
    if (!fijo && mes <= ULTIMO_MES_HISTORICO) return null;
    const m = fijo ?? mesDesdeLegajos(emps, mes, hoy);
    const promedio = (m.dotInicio + m.dotFin) / 2;
    const motivos = m.motivos ?? {};
    const bajasIndice = m.bajas - MOTIVOS_FUERA_DEL_INDICE.reduce((a, k) => a + (motivos[k] ?? 0), 0);
    return {
      ...m,
      motivos,
      bajasIndice,
      promedio,
      indice: indice(bajasIndice, promedio),
      fuente: fijo ? 'rrhh' : 'odoo',
      enCurso: mes === hoy.slice(0, 7),
    };
  });
}

export interface AcumuladoRotacion {
  bajas: number;
  bajasIndice: number;
  altas: number;
  promedio: number;
  indice: number;
}

/** Bajas de varios meses sobre la dotación promedio de esos meses. */
export function acumularRotacion(meses: (MesRotacion | null)[]): AcumuladoRotacion | null {
  const con = meses.filter((m): m is MesRotacion => m !== null);
  if (con.length === 0) return null;
  const bajas = con.reduce((a, m) => a + m.bajas, 0);
  const bajasIndice = con.reduce((a, m) => a + m.bajasIndice, 0);
  const promedio = con.reduce((a, m) => a + m.promedio, 0) / con.length;
  return { bajas, bajasIndice, altas: con.reduce((a, m) => a + m.altas, 0), promedio, indice: indice(bajasIndice, promedio) };
}

export interface AnioRotacion extends AcumuladoRotacion {
  anio: number;
  /** Meses con dato. */
  meses: number;
  enCurso: boolean;
}

/** Índice anual (el acumulado a diciembre, o a hoy en el año en curso) de cada año con datos. */
export function anualRotacion(anios: number[], hoy: string, emps: EmpleadoRotacion[], historico: MesHistorico[]): AnioRotacion[] {
  return anios.flatMap((anio) => {
    const serie = serieRotacion(anio, hoy, emps, historico);
    const acumulado = acumularRotacion(serie);
    return acumulado ? [{ ...acumulado, anio, meses: serie.filter(Boolean).length, enCurso: String(anio) === hoy.slice(0, 4) }] : [];
  });
}
