import type { PersonaProductividad, Sector } from './productividad-puestos';

/**
 * Préstamos entre Living y Colchones aplicados a la productividad. Código puro (sin Odoo ni Supabase).
 *
 * Una foto diaria (tabla `productividad_prestamos_fotos`) dice qué días se registró «Líneas y dotación»; sus filas
 * (`productividad_prestamos`) dicen quién estaba prestado y en qué sector trabajó. Dotación solo sabe «día completo»:
 * no guarda horas, así que ese día TODAS las horas fichadas de la persona pasan al sector donde trabajó.
 * Días sin foto, o personas que no figuran en la foto, quedan en el sector de su departamento de Odoo (comportamiento anterior).
 */

export interface PrestamoFila {
  dia: string;
  empleadoId: number;
  destino: Sector;
}

export interface ResumenPrestamos {
  /** false si las tablas todavía no existen en Supabase. */
  disponible: boolean;
  /** Primer día con foto (de toda la historia, no solo del período pedido). */
  primeraFoto: string | null;
  /** Días con foto dentro del período. */
  diasConFoto: number;
  /** Horas fichadas que pasaron de un sector a otro en el período. */
  horasMovidas: number;
  /** Personas distintas con algún día prestado en el período. */
  personas: number;
  /** Horas movidas por sector de destino. */
  horasA: Record<Sector, number>;
}

export function resumenVacio(disponible = false): ResumenPrestamos {
  return { disponible, primeraFoto: null, diasConFoto: 0, horasMovidas: 0, personas: 0, horasA: { living: 0, colchones: 0, apoyo: 0 } };
}

/**
 * Pasa las horas de los días prestados al sector de destino. Si una persona tiene días prestados, queda una fila extra con el mismo id
 * y `prestadoDe` (sector de origen) que lleva esas horas; la fila original conserva el resto. Sin filas devuelve las mismas personas.
 */
export function aplicarPrestamos(personas: PersonaProductividad[], prestamos: PrestamoFila[], fotos: Set<string>): { personas: PersonaProductividad[]; resumen: Omit<ResumenPrestamos, 'disponible' | 'primeraFoto' | 'diasConFoto'> } {
  const resumen = { horasMovidas: 0, personas: 0, horasA: { living: 0, colchones: 0, apoyo: 0 } as Record<Sector, number> };
  if (prestamos.length === 0) return { personas, resumen };
  const porPersona = new Map<number, Map<string, Sector>>();
  for (const f of prestamos) {
    if (!fotos.has(f.dia)) continue;
    let m = porPersona.get(f.empleadoId);
    if (!m) porPersona.set(f.empleadoId, (m = new Map()));
    m.set(f.dia, f.destino);
  }
  const salida: PersonaProductividad[] = [];
  for (const p of personas) {
    const dias = porPersona.get(p.id);
    if (!dias) {
      salida.push(p);
      continue;
    }
    const propias: Record<string, number> = {};
    const ajenas = new Map<Sector, Record<string, number>>();
    for (const [dia, h] of Object.entries(p.horas)) {
      const destino = dias.get(dia);
      if (!destino || destino === p.sector) {
        propias[dia] = h;
        continue;
      }
      let a = ajenas.get(destino);
      if (!a) ajenas.set(destino, (a = {}));
      a[dia] = h;
      resumen.horasMovidas += h;
      resumen.horasA[destino] += h;
    }
    if (ajenas.size > 0) resumen.personas += 1;
    salida.push({ ...p, horas: propias });
    for (const [destino, horas] of ajenas) salida.push({ ...p, sector: destino, prestadoDe: p.sector, horas, sinSalida: [] });
  }
  return { personas: salida, resumen };
}
