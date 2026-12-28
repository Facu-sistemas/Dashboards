import { searchReadAll } from './client';
import { alertasDe, contarDiasHabiles, diasHabilesPorMes, fechaArgentina, horasEntre, type ParadaMant } from '../mantenimiento';
import { getBusinessDayChecker } from './business-calendar';

/**
 * Planta > Mantenimiento: solicitudes de `maintenance.request` cuya detección cae en el período (solo lectura).
 * Los cálculos viven en src/lib/mantenimiento.ts.
 */

export interface MantenimientoResult {
  desde: string;
  hasta: string;
  paradas: ParadaMant[];
  /** Días hábiles del período según el calendario laboral de Odoo (feriados incluidos). */
  diasHabiles: number;
  /** Días hábiles de cada mes ('YYYY-MM') del rango, recortados al rango (el mes en curso cuenta hasta `hasta`). */
  diasHabilesPorMes: Record<string, number>;
}

export interface EquipoMant {
  id: number;
  nombre: string;
  codigo: string;
  /** Categoría del equipo en Odoo (la usamos como sector); vacío si no tiene. */
  categoria: string;
}

interface Row extends Record<string, unknown> {
  id: number;
  name: string;
  maintenance_type: 'preventive' | 'corrective' | false;
  x_studio_tipo_problema: string | false;
  equipment_id: [number, string] | false;
  maintenance_team_id: [number, string] | false;
  employee_id: [number, string] | false;
  stage_id: [number, string] | false;
  x_studio_fecha_deteccion: string | false;
  x_studio_fecha_mantenimiento: string | false;
  x_studio_fecha_reparacion: string | false;
  x_studio_fecha_finalizado: string | false;
  duration: number | false;
}

interface EquipoRow extends Record<string, unknown> {
  id: number;
  name: string;
  x_studio_cdigo: string | false;
  category_id?: [number, string] | false;
}

/** Medianoche argentina (UTC−3) de un día ISO, en el formato UTC de Odoo. */
function inicioDiaUtc(iso: string): string {
  const d = new Date(Date.parse(`${iso}T00:00:00Z`) + 3 * 3_600_000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
function sumarDia(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

export async function getMantenimiento(desde: string, hasta: string): Promise<MantenimientoResult> {
  const rows = await searchReadAll<Row>({
    model: 'maintenance.request',
    domain: [
      ['x_studio_fecha_deteccion', '>=', inicioDiaUtc(desde)],
      ['x_studio_fecha_deteccion', '<', inicioDiaUtc(sumarDia(hasta))],
    ],
    fields: [
      'name',
      'maintenance_type',
      'x_studio_tipo_problema',
      'equipment_id',
      'maintenance_team_id',
      'employee_id',
      'stage_id',
      'x_studio_fecha_deteccion',
      'x_studio_fecha_mantenimiento',
      'x_studio_fecha_reparacion',
      'x_studio_fecha_finalizado',
      'duration',
    ],
    order: 'x_studio_fecha_deteccion desc, id desc',
  });

  const idsEquipo = [...new Set(rows.map((r) => (r.equipment_id ? r.equipment_id[0] : 0)).filter(Boolean))];
  const equipos = idsEquipo.length
    ? await searchReadAll<EquipoRow>({ model: 'maintenance.equipment', domain: [['id', 'in', idsEquipo]], fields: ['name', 'x_studio_cdigo'], context: { active_test: false } })
    : [];
  const codigo = new Map(equipos.map((e) => [e.id, e.x_studio_cdigo || '']));

  const paradas: ParadaMant[] = rows.map((r) => {
    const deteccion = r.x_studio_fecha_deteccion || null;
    const intervencion = r.x_studio_fecha_mantenimiento || null;
    const reparacion = r.x_studio_fecha_reparacion || null;
    const finalizado = r.x_studio_fecha_finalizado || null;
    const horasParada = r.duration || 0;
    return {
      id: r.id,
      nombre: r.name,
      equipoId: r.equipment_id ? r.equipment_id[0] : 0,
      tipo: r.maintenance_type === 'preventive' ? 'preventivo' : 'correctivo',
      tipoProblema: r.x_studio_tipo_problema || '',
      equipo: r.equipment_id ? r.equipment_id[1] : '',
      codigo: r.equipment_id ? (codigo.get(r.equipment_id[0]) ?? '') : '',
      tecnico: r.maintenance_team_id ? r.maintenance_team_id[1] : '',
      reportadoPor: r.employee_id ? r.employee_id[1] : '',
      etapa: r.stage_id ? r.stage_id[1] : '',
      deteccion,
      intervencion,
      reparacion,
      finalizado,
      fecha: deteccion ? fechaArgentina(deteccion) : '',
      horasParada,
      horasTrabajo: horasEntre(intervencion, reparacion),
      alertas: alertasDe({ deteccion, intervencion, reparacion, finalizado, horasParada }),
    };
  });

  const esHabil = await getBusinessDayChecker();
  return { desde, hasta, paradas, diasHabiles: contarDiasHabiles(desde, hasta, esHabil), diasHabilesPorMes: diasHabilesPorMes(desde, hasta, esHabil) };
}

/** Máquinas activas de `maintenance.equipment`, para elegir cuáles son críticas (solo lectura). */
export async function getEquiposMantenimiento(): Promise<EquipoMant[]> {
  const rows = await searchReadAll<EquipoRow>({ model: 'maintenance.equipment', domain: [], fields: ['name', 'x_studio_cdigo', 'category_id'], order: 'name asc' });
  return rows.map((e) => ({ id: e.id, nombre: e.name, codigo: e.x_studio_cdigo || '', categoria: e.category_id ? e.category_id[1] : '' }));
}
