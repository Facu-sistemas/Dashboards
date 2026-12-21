/** Tipos y estructura por defecto de «Líneas y dotación» (Producción > Más Detalles). Se comparte entre el servidor y la pantalla. */

export const AREAS_DOTACION = ['Living', 'Colchones'] as const;
export type AreaDotacion = (typeof AREAS_DOTACION)[number];

export const ROLES_DOTACION = ['Operario', 'Costurera', 'Embalaje', 'Resortes'] as const;
export type RolDotacion = (typeof ROLES_DOTACION)[number];

export type TipoAusencia = 'Vacaciones' | 'Licencia médica' | 'Licencia';

export interface PersonaDotacion {
  /** id de hr.employee en Odoo */
  id: number;
  nombre: string;
  area: AreaDotacion;
  /** Puesto de la ficha en Odoo (ej. «Colaborador nivel 4»), solo informativo. */
  puesto: string | null;
}

export interface AusenciaDotacion {
  /** id de hr.leave en Odoo */
  id: number;
  /** id de hr.employee */
  pid: number;
  tipo: TipoAusencia;
  /** Nombre del tipo de ausencia en Odoo (ej. «Baja por enfermedad»). */
  motivo: string;
  /** Primer y último día fuera, inclusive (AAAA-MM-DD, hora argentina). */
  desde: string;
  hasta: string;
}

export interface PuestoDotacion {
  id: string;
  rol: RolDotacion;
}

export interface LineaDotacion {
  id: string;
  area: AreaDotacion;
  nombre: string;
  nota: string;
  puestos: PuestoDotacion[];
}

/** Lo que se decide en la web y no existe en Odoo: la estructura de líneas y puestos, quién es titular, el rol de cada persona y quién cubre cada ausencia. */
export interface EstadoDotacion {
  lineas: LineaDotacion[];
  /** puesto → hr.employee titular */
  asig: Record<string, number>;
  /** hr.employee → rol (si falta, «Operario») */
  roles: Record<string, RolDotacion>;
  /** hr.leave → hr.employee que cubre */
  cubre: Record<string, number>;
}

/** Línea de la planta tal como la dibujó Producción: Living con 3 operarios y 2 costureras por línea; Colchones por líneas, embalaje, resortes y costura. */
export function estructuraInicial(): LineaDotacion[] {
  const L = (id: string, area: AreaDotacion, nombre: string, roles: RolDotacion[], nota = ''): LineaDotacion => ({
    id,
    area,
    nombre,
    nota,
    puestos: roles.map((rol, i) => ({ id: `${id}-${i + 1}`, rol })),
  });
  const r = (x: RolDotacion, n: number): RolDotacion[] => Array<RolDotacion>(n).fill(x);
  const LV: RolDotacion[] = [...r('Operario', 3), ...r('Costurera', 2)];
  return [
    L('lv3', 'Living', 'Línea 3', LV),
    L('lv6', 'Living', 'Línea 6', LV),
    L('lv2', 'Living', 'Línea 2', LV),
    L('co1', 'Colchones', 'Línea 1', r('Operario', 2)),
    L('co2', 'Colchones', 'Línea 2', r('Operario', 2)),
    L('co3', 'Colchones', 'Línea 3', ['Operario'], '1 persona hace el trabajo de 2'),
    L('co4', 'Colchones', 'Línea 4', r('Operario', 4)),
    L('em1', 'Colchones', 'Embalaje · Mesa 1', r('Embalaje', 2)),
    L('em2', 'Colchones', 'Embalaje · Mesa 2', r('Embalaje', 3)),
    L('res', 'Colchones', 'Armado de resortes', ['Resortes']),
    L('cco', 'Colchones', 'Costura colchones', r('Costurera', 5)),
  ];
}

export function estadoVacio(): EstadoDotacion {
  return { lineas: estructuraInicial(), asig: {}, roles: {}, cubre: {} };
}
