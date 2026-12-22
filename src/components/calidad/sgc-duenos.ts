import type { Hallazgo } from './sgc-types';

/**
 * Dueños de los hallazgos del SGC. Cada responsable de la lista de no conformidades pertenece a un dueño (Producción, Comercial,
 * Logística, Administración) y cada dueño tiene un mismo objetivo: cero no conformidades abiertas. Los cerrados no cuentan.
 * Agrupación definida por Gastón (21/12/2026).
 */
export type DuenoSgc = 'produccion' | 'comercial' | 'logistica' | 'administracion';

export const OBJETIVO_NC_ABIERTAS = 0;

export const DUENOS_SGC: { id: DuenoSgc; nombre: string; detalle: string }[] = [
  { id: 'produccion', nombre: 'Producción', detalle: 'Espumado, Líderes de almacenes MP-I-PP, Producción (Living, Colchones y general) y Planificación' },
  { id: 'comercial', nombre: 'Comercial', detalle: 'Oficina técnica' },
  { id: 'logistica', nombre: 'Logística', detalle: 'Logística y Depósito logística' },
  { id: 'administracion', nombre: 'Administración', detalle: 'Compras' },
];

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Dueño de un responsable (texto libre de la planilla); null si no se reconoce. */
export function duenoDe(responsable: string): DuenoSgc | null {
  const r = norm(responsable);
  if (!r) return null;
  if (r.includes('logistica')) return 'logistica';
  if (r.includes('compras')) return 'administracion';
  if (r.includes('tecnica')) return 'comercial';
  if (r.includes('espumado') || r.includes('almacenes') || r.includes('produccion') || r.includes('planificacion')) return 'produccion';
  return null;
}

export const nombreDueno = (d: DuenoSgc) => DUENOS_SGC.find((x) => x.id === d)!.nombre;

export interface ResumenDueno {
  abiertas: number;
  sin: number;
  proc: number;
  /** Responsable → abiertas, de mayor a menor. */
  porResponsable: [string, number][];
}

/** Solo lo abierto: lo finalizado desaparece. `null` en la clave = responsables que no se reconocen. */
export function abiertasPorDueno(hallazgos: Hallazgo[]): Record<DuenoSgc | 'sin-dueno', ResumenDueno> {
  const vacio = (): ResumenDueno => ({ abiertas: 0, sin: 0, proc: 0, porResponsable: [] });
  const r: Record<DuenoSgc | 'sin-dueno', ResumenDueno> = { produccion: vacio(), comercial: vacio(), logistica: vacio(), administracion: vacio(), 'sin-dueno': vacio() };
  const resp = new Map<string, Map<string, number>>();
  for (const h of hallazgos) {
    if (h.estado === 'finalizado') continue;
    const d = duenoDe(h.responsable) ?? 'sin-dueno';
    const x = r[d];
    x.abiertas++;
    if (h.estado === 'sin_tratamiento') x.sin++;
    else x.proc++;
    const nombre = h.responsable.trim() || 'Sin asignar';
    const m = resp.get(d) ?? new Map<string, number>();
    m.set(nombre, (m.get(nombre) ?? 0) + 1);
    resp.set(d, m);
  }
  for (const [d, m] of resp) r[d as DuenoSgc | 'sin-dueno'].porResponsable = [...m.entries()].sort((a, b) => b[1] - a[1]);
  return r;
}
