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
  /** Últimos movimientos, el más nuevo primero. `por` lo completa el servidor con el usuario que guardó. */
  historial?: MovimientoDotacion[];
}

export interface MovimientoDotacion {
  /** Fecha y hora ISO. */
  f: string;
  msg: string;
  por: string;
}

export const MAX_HISTORIAL_DOTACION = 100;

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

export interface PrestamoDia {
  /** hr.employee */
  empleadoId: number;
  nombre: string;
  /** Área del departamento de Odoo de la persona. */
  origen: AreaDotacion;
  /** Área de la línea donde trabajó ese día. */
  destino: AreaDotacion;
  linea: string;
  puesto: string;
  /** Titular del puesto o cobertura de un titular ausente. */
  tipo: 'titular' | 'cobertura';
}

/**
 * Quién está prestado el día `dia` (AAAA-MM-DD): persona asignada a un puesto de una línea de OTRA área, ya sea como titular o cubriendo
 * a un titular ausente. Misma regla que el plan de la pantalla de Líneas y dotación: el titular ausente no cuenta, y el que cubre solo si
 * no está ausente ni ya trabajando en otro puesto. Dotación guarda el día completo, no horas.
 */
export function prestamosDelDia(est: EstadoDotacion, personas: PersonaDotacion[], ausencias: AusenciaDotacion[], dia: string): PrestamoDia[] {
  const porId = new Map(personas.map((p) => [p.id, p]));
  const ausDe = (pid: number) => ausencias.find((a) => a.pid === pid && a.desde <= dia && dia <= a.hasta) ?? null;
  const trabajando = new Set<number>();
  const slots: { linea: LineaDotacion; puesto: PuestoDotacion; persona: PersonaDotacion; tipo: 'titular' | 'cobertura' }[] = [];
  const pendientes: { linea: LineaDotacion; puesto: PuestoDotacion; cubre: PersonaDotacion }[] = [];
  for (const linea of est.lineas) {
    for (const puesto of linea.puestos) {
      const titular = porId.get(est.asig[puesto.id] ?? -1);
      if (!titular) continue;
      const aus = ausDe(titular.id);
      if (!aus) {
        trabajando.add(titular.id);
        slots.push({ linea, puesto, persona: titular, tipo: 'titular' });
      } else {
        const c = porId.get(est.cubre[String(aus.id)] ?? -1);
        if (c && !ausDe(c.id)) pendientes.push({ linea, puesto, cubre: c });
      }
    }
  }
  for (const s of pendientes) {
    if (trabajando.has(s.cubre.id)) continue;
    trabajando.add(s.cubre.id);
    slots.push({ linea: s.linea, puesto: s.puesto, persona: s.cubre, tipo: 'cobertura' });
  }
  return slots
    .filter((s) => s.persona.area !== s.linea.area)
    .map((s) => ({
      empleadoId: s.persona.id,
      nombre: s.persona.nombre,
      origen: s.persona.area,
      destino: s.linea.area,
      linea: s.linea.nombre,
      puesto: s.puesto.rol,
      tipo: s.tipo,
    }));
}

export function estadoVacio(): EstadoDotacion {
  return { lineas: estructuraInicial(), asig: {}, roles: {}, cubre: {} };
}
