import { searchReadAll } from './client';
import { getArgentinaTodayIso } from './oee';
import historico from '@/data/rrhh-rotacion-historico.json';
import { motivoBaja, serieRotacion, type EmpleadoRotacion, type MesHistorico, type MesRotacion } from '@/lib/rrhh-rotacion';

/** Frontera Living S.A. Los de la empresa "Presupuesto" son externos y no cuentan. */
export const COMPANIA_FL = 1;

/**
 * Activos en Odoo que ya no son empleados: siguen trabajando tercerizados y no se archivan porque los usan las rutinas de cobranzas y
 * comisiones. No cuentan en la dotación. Por id de `hr.employee`.
 */
export const TERCERIZADOS: ReadonlyMap<number, string> = new Map([
  [1336, 'Miranda Mario'], // viajante, jubilado el 19/04/2024 (RRHH, 29/12/2026)
]);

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
  const todos = await searchReadAll<Row>({
    model: 'hr.employee',
    domain: [
      ['active', 'in', [true, false]],
      ['company_id', '=', COMPANIA_FL],
    ],
    fields: ['name', 'active', 'x_studio_fecha_ingreso', 'departure_date', 'departure_reason_id', 'department_id'],
  });
  const rows = todos.filter((r) => !TERCERIZADOS.has(r.id));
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
  return {
    anio,
    hoy,
    serie: serieRotacion(anio, hoy, emps, fijos),
    anios: [...new Set([...fijos.map((h) => Number(h.mes.slice(0, 4))), anioHoy])].sort((a, b) => a - b),
    movimientos: movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha)),
    activosHoy: rows.filter((r) => r.active).length,
    excluidos: rows.filter((r) => !esReal(r)).map((r) => r.name),
    tercerizados: [...TERCERIZADOS.values()],
    sinIngreso: rows.filter((r) => r.active && !r.x_studio_fecha_ingreso).map((r) => r.name),
  };
}
