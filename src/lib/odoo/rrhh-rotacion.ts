import { searchReadAll } from './client';
import { EMPLEADOS_FL, TERCERIZADOS } from './rrhh-empleados';
import { getArgentinaTodayIso } from './oee';
import historico from '@/data/rrhh-rotacion-historico.json';
import { anualRotacion, motivoBaja, serieRotacion, ULTIMO_MES_HISTORICO, type AnioRotacion, type EmpleadoRotacion, type MesHistorico, type MesRotacion } from '@/lib/rrhh-rotacion';

type Row = {
  id: number;
  name: string;
  active: boolean;
  x_studio_fecha_ingreso: string | false;
  departure_date: string | false;
  departure_reason_id: [number, string] | false;
  department_id: [number, string] | false;
};

export interface MovimientoRotacion {
  id: number;
  nombre: string;
  sector: string;
  tipo: 'alta' | 'baja';
  fecha: string;
  motivo: string | null;
}

export interface RrhhRotacionResult {
  anio: number;
  hoy: string;
  serie: (MesRotacion | null)[];
  /** Años con datos, para el desplegable. */
  anios: number[];
  /** Índice anual de cada año con datos. */
  anual: AnioRotacion[];
  /** Altas y bajas del año según Odoo (persona por persona). */
  movimientos: MovimientoRotacion[];
  activosHoy: number;
  /** Archivados que no se cuentan porque no son legajos reales (sin ingreso ni departamento). */
  excluidos: string[];
  tercerizados: string[];
  /** Legajos activos sin fecha de ingreso: se asumen presentes desde siempre. */
  sinIngreso: string[];
}

/** Rotación de personal del año. Empleados activos y archivados de Frontera Living. SOLO LECTURA de Odoo. */
export async function getRrhhRotacion(anio: number): Promise<RrhhRotacionResult> {
  const hoy = getArgentinaTodayIso();
  const rows = await searchReadAll<Row>({
    model: 'hr.employee',
    domain: [
      ['active', 'in', [true, false]],
      ...EMPLEADOS_FL,
    ],
    fields: ['name', 'active', 'x_studio_fecha_ingreso', 'departure_date', 'departure_reason_id', 'department_id'],
  });
  // Un archivado sin ingreso ni departamento es una ficha de prueba ("jor", "enfermedad"…), y sin fecha de baja no se puede ubicar en un mes.
  const esReal = (r: Row) => r.active || (Boolean(r.departure_date) && Boolean(r.x_studio_fecha_ingreso || r.department_id));
  const emps: EmpleadoRotacion[] = rows.filter(esReal).map((r) => ({
    id: r.id,
    nombre: r.name,
    sector: r.department_id ? r.department_id[1].split(' / ').pop()! : 'Sin sector',
    ingreso: r.x_studio_fecha_ingreso || null,
    // Un activo con fecha de baja vieja es alguien que volvió: hoy está.
    egreso: r.active ? null : r.departure_date || null,
    motivo: !r.active && r.departure_reason_id ? motivoBaja(r.departure_reason_id[1]) : null,
  }));
  const fijos = historico as MesHistorico[];
  const delAnio = (d: string | null): d is string => d !== null && d.startsWith(`${anio}-`) && d <= hoy;
  const movimientos = emps.flatMap((e) => {
    const base = { id: e.id, nombre: e.nombre, sector: e.sector };
    const r: MovimientoRotacion[] = [];
    if (delAnio(e.ingreso)) r.push({ ...base, tipo: 'alta', fecha: e.ingreso, motivo: null });
    if (delAnio(e.egreso)) r.push({ ...base, tipo: 'baja', fecha: e.egreso, motivo: e.motivo });
    return r;
  });
  const anioHoy = Number(hoy.slice(0, 4));
  const anios = [...new Set([...fijos.map((h) => Number(h.mes.slice(0, 4))), anioHoy])].sort((a, b) => a - b);
  // Desde 2027 no hay dato fijo: los años intermedios también se calculan.
  for (let a = Number(ULTIMO_MES_HISTORICO.slice(0, 4)) + 1; a < anioHoy; a++) if (!anios.includes(a)) anios.push(a);
  anios.sort((a, b) => a - b);
  return {
    anio,
    hoy,
    serie: serieRotacion(anio, hoy, emps, fijos),
    anios,
    anual: anualRotacion(anios, hoy, emps, fijos),
    movimientos: movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha)),
    activosHoy: rows.filter((r) => r.active).length,
    excluidos: rows.filter((r) => !esReal(r)).map((r) => r.name),
    tercerizados: [...TERCERIZADOS.values()],
    sinIngreso: rows.filter((r) => r.active && !r.x_studio_fecha_ingreso).map((r) => r.name),
  };
}
