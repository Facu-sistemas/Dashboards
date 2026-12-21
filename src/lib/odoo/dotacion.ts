import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import type { AreaDotacion, AusenciaDotacion, PersonaDotacion, TipoAusencia } from '@/lib/dotacion';

/**
 * Personas y ausencias de «Líneas y dotación» (Producción > Más Detalles), en vivo desde Odoo y solo lectura.
 *  - Personas: empleados activos (`hr.employee`) cuyo departamento termina en LIVING o COLCHONES.
 *  - Ausencias: `hr.leave` aprobadas de esas personas, de días completos (las cargadas por horas no sacan a nadie del puesto).
 * Quién es titular de cada puesto de una línea no existe en Odoo: eso se guarda en la web (Supabase, `dotacion_estado`).
 */

const TTL_MS = 2 * 60_000;
const VENTANA_ATRAS = 30;
const VENTANA_ADELANTE = 120;
const ARG_UTC_OFFSET_H = 3;

interface EmpleadoRow {
  [key: string]: unknown;
  id: number;
  name: string;
  department_id: [number, string] | false;
  job_title: string | false;
}

interface LeaveRow {
  [key: string]: unknown;
  id: number;
  employee_id: [number, string];
  holiday_status_id: [number, string];
  date_from: string;
  date_to: string;
  request_unit_hours: boolean;
}

export interface DotacionOdoo {
  personas: PersonaDotacion[];
  ausencias: AusenciaDotacion[];
  desde: string;
  hasta: string;
}

function areaDe(depto: string | false): AreaDotacion | null {
  if (!depto) return null;
  const ultimo = depto.split('/').pop()!.trim().toUpperCase();
  if (ultimo === 'LIVING') return 'Living';
  if (ultimo === 'COLCHONES') return 'Colchones';
  return null;
}

export function tipoAusencia(nombre: string): TipoAusencia {
  const n = nombre.toLowerCase();
  if (n.includes('vacac')) return 'Vacaciones';
  if (/enferm|accident|m[eé]dic|\bart\b/.test(n)) return 'Licencia médica';
  return 'Licencia';
}

/** «2027-03-01 09:00:00» (UTC) → día en hora argentina. */
function diaArgentino(utc: string): string {
  const t = Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000;
  return new Date(t).toISOString().slice(0, 10);
}

export async function getDotacionOdoo(): Promise<DotacionOdoo> {
  const hoy = getArgentinaTodayIso();
  const desde = addDaysIso(hoy, -VENTANA_ATRAS);
  const hasta = addDaysIso(hoy, VENTANA_ADELANTE);

  return withTtlCache(`dotacion-odoo:${hoy}`, TTL_MS, async () => {
    const empleados = await searchReadAll<EmpleadoRow>({
      model: 'hr.employee',
      domain: [['active', '=', true]],
      fields: ['name', 'department_id', 'job_title'],
      order: 'name asc',
    });
    const personas: PersonaDotacion[] = [];
    for (const e of empleados) {
      const area = areaDe(e.department_id ? e.department_id[1] : false);
      if (area) personas.push({ id: e.id, nombre: e.name, area, puesto: e.job_title || null });
    }
    const ids = new Set(personas.map((p) => p.id));

    const leaves = await searchReadAll<LeaveRow>({
      model: 'hr.leave',
      domain: [
        ['state', 'in', ['validate', 'validate1']],
        ['employee_id', 'in', [...ids]],
        ['date_to', '>=', `${desde} 00:00:00`],
        ['date_from', '<=', `${hasta} 23:59:59`],
      ],
      fields: ['employee_id', 'holiday_status_id', 'date_from', 'date_to', 'request_unit_hours'],
      order: 'date_from asc',
    });
    const ausencias: AusenciaDotacion[] = leaves
      .filter((l) => !l.request_unit_hours)
      .map((l) => ({
        id: l.id,
        pid: l.employee_id[0],
        tipo: tipoAusencia(l.holiday_status_id[1]),
        motivo: l.holiday_status_id[1],
        desde: diaArgentino(l.date_from),
        hasta: diaArgentino(l.date_to),
      }));

    return { personas, ausencias, desde, hasta };
  });
}
