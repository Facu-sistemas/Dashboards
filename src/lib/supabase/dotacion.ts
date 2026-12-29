import { getSupabaseAdminClient } from './admin';
import { estadoVacio, type EstadoDotacion } from '@/lib/dotacion';

/**
 * Lo de «Líneas y dotación» que no está en Odoo: estructura de líneas y puestos, titular de cada puesto, rol de cada persona y quién cubre
 * cada ausencia. Una sola fila con todo el estado. Tabla creada a mano en Supabase (no hay migraciones en el repo):
 *
 *   create table dotacion_estado (
 *     clave text primary key,
 *     valor jsonb not null,
 *     actualizado_por text,
 *     updated_at timestamptz not null default now()
 *   );
 *   alter table dotacion_estado enable row level security;  -- default-deny, acceso solo vía /api
 *   grant select, insert, update, delete on public.dotacion_estado to service_role;
 *
 * Si la tabla no existe, la lectura devuelve `disponible: false`: la pantalla muestra la estructura inicial y avisa que no se puede guardar.
 */

const CLAVE = 'lineas_y_dotacion';

export async function leerEstadoDotacion(): Promise<{ disponible: boolean; estado: EstadoDotacion; actualizado: string | null }> {
  const { data, error } = await getSupabaseAdminClient().from('dotacion_estado').select('valor, updated_at').eq('clave', CLAVE).maybeSingle();
  if (error) {
    console.error('[dotacion]', error.message);
    return { disponible: false, estado: estadoVacio(), actualizado: null };
  }
  if (!data) return { disponible: true, estado: estadoVacio(), actualizado: null };
  const v = data.valor as Partial<EstadoDotacion>;
  const base = estadoVacio();
  return {
    disponible: true,
    estado: {
      lineas: Array.isArray(v.lineas) && v.lineas.length ? v.lineas : base.lineas,
      asig: v.asig ?? {},
      roles: v.roles ?? {},
      cubre: v.cubre ?? {},
      historial: Array.isArray(v.historial) ? v.historial : [],
    },
    actualizado: String(data.updated_at),
  };
}

function mismoInstante(a: string | null, b: string | null): boolean {
  if (!a || !b) return a === b;
  return new Date(a).getTime() === new Date(b).getTime();
}

/**
 * Guarda el estado completo. `base` es la marca de la última versión que vio quien guarda: si otra persona guardó en el medio devuelve
 * `conflicto` y no escribe (la pantalla vuelve a leer y reaplica lo que hizo esa persona).
 */
export async function guardarEstadoDotacion(estado: EstadoDotacion, usuario: string, base: string | null): Promise<{ conflicto: true } | { conflicto: false; actualizado: string }> {
  const db = getSupabaseAdminClient();
  const { data: actual, error: eSel } = await db.from('dotacion_estado').select('updated_at').eq('clave', CLAVE).maybeSingle();
  if (eSel) throw new Error(eSel.message);
  if (actual && !mismoInstante(String(actual.updated_at), base)) return { conflicto: true };
  const ahora = new Date().toISOString();
  const { error } = await db.from('dotacion_estado').upsert({ clave: CLAVE, valor: estado, actualizado_por: usuario, updated_at: ahora });
  if (error) throw new Error(error.message);
  return { conflicto: false, actualizado: ahora };
}
