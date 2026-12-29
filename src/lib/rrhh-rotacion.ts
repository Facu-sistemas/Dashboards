/**
 * Índice de rotación de personal, con la definición de RRHH (Juan, 12/2026). Funciones puras, sin Odoo.
 *
 *   dotación final    = dotación inicial + altas − bajas
 *   dotación promedio = (dotación inicial + dotación final) / 2
 *   índice del mes    = bajas del mes / dotación promedio × 100
 *   índice acumulado  = bajas de enero al mes / promedio de las dotaciones promedio de esos meses × 100
 *
 * La dotación inicial es la del cierre del mes anterior: quien entra el día 1 cuenta como alta, no como inicio.
 */

/** Hasta este mes manda el histórico fijo que pasa RRHH; desde el siguiente se calcula siempre desde Odoo. */
export const ULTIMO_MES_HISTORICO = '2026-12';
/** Antes de este mes Odoo no sirve ni como provisorio (los legajos se cargaron a mediados de 2025). */
export const PRIMER_MES_ODOO = '2026-01';

export const MOTIVOS_BAJA = ['Renuncia', 'Fin de prueba', 'Acuerdo de partes', 'Despido', 'Jubilación', 'Otras'] as const;
export type MotivoBaja = (typeof MOTIVOS_BAJA)[number];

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
  promedio: number;
  indice: number | null;
  /** rrhh = dato fijo de RRHH; odoo = calculado; provisorio = calculado de Odoo hasta que llegue el dato fijo. */
  fuente: 'rrhh' | 'odoo' | 'provisorio';
  enCurso: boolean;
}

export function motivoBaja(odoo: string): MotivoBaja {
  const s = odoo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (s.includes('renuncia')) return 'Renuncia';
  if (s.includes('prueba')) return 'Fin de prueba';
  if (s.includes('acuerdo')) return 'Acuerdo de partes';
  if (s.includes('despido')) return 'Despido';
  if (s.includes('jubilacion')) return 'Jubilación';
  return 'Otras';
}

const finDeMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
const indice = (bajas: number, promedio: number) => (promedio > 0 ? (bajas / promedio) * 100 : null);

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
    if (!fijo && mes < PRIMER_MES_ODOO) return null;
    const m = fijo ?? mesDesdeLegajos(emps, mes, hoy);
    const promedio = (m.dotInicio + m.dotFin) / 2;
    return {
      ...m,
      motivos: m.motivos ?? {},
      promedio,
      indice: indice(m.bajas, promedio),
      fuente: fijo ? 'rrhh' : mes <= ULTIMO_MES_HISTORICO ? 'provisorio' : 'odoo',
      enCurso: mes === hoy.slice(0, 7),
    };
  });
}

export interface AcumuladoRotacion {
  bajas: number;
  altas: number;
  promedio: number;
  indice: number | null;
}

/** Bajas de varios meses sobre la dotación promedio de esos meses. */
export function acumularRotacion(meses: (MesRotacion | null)[]): AcumuladoRotacion | null {
  const con = meses.filter((m): m is MesRotacion => m !== null);
  if (con.length === 0) return null;
  const bajas = con.reduce((a, m) => a + m.bajas, 0);
  const promedio = con.reduce((a, m) => a + m.promedio, 0) / con.length;
  return { bajas, altas: con.reduce((a, m) => a + m.altas, 0), promedio, indice: indice(bajas, promedio) };
}
