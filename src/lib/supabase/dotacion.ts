import { getSupabaseAdminClient } from './admin';
import { faltaSql } from './admin-panel';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { estadoVacio, type EstadoDotacion } from '@/lib/dotacion';

/**
 * Lo de «Líneas y dotación» que no está en Odoo: estructura de líneas y puestos, titular de cada puesto, rol de cada persona y quién cubre
 * cada ausencia. Se guarda por día en `dotacion_dias` (docs/dotacion-dias.sql): cada fila es cómo quedó ese día y un día sin fila usa la del
 * último día anterior que tenga. Así un cambio de hoy vale también para los días que siguen y no toca los
 * anteriores. Corregir un día pasado cambia solo ese día.
 *
 * `dotacion_estado` es lo guardado antes de tener días: vale para los días anteriores a la primera fila y, si `dotacion_dias` todavía no
 * existe, se sigue guardando ahí como antes (`porDia: false`). Tabla creada a mano en Supabase (no hay migraciones en el repo):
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

export interface DotacionGuardada {
  disponible: boolean;
  /** false = falta correr docs/dotacion-dias.sql: hay un solo estado para todos los días. */
  porDia: boolean;
  estado: EstadoDotacion;
  /** Marca de la versión leída (día de origen + instante). Vuelve en `base` al guardar para detectar si otra persona guardó en el medio. */
  actualizado: string | null;
}

function normalizar(valor: unknown): EstadoDotacion {
  const v = valor as Partial<EstadoDotacion>;
  const base = estadoVacio();
  return {
    lineas: Array.isArray(v.lineas) && v.lineas.length ? v.lineas : base.lineas,
    asig: v.asig ?? {},
    roles: v.roles ?? {},
    cubre: v.cubre ?? {},
    historial: Array.isArray(v.historial) ? v.historial : [],
  };
}

/** Fila que vale para `dia`: la de ese día, la del último día anterior guardado, o el estado único de antes. */
async function filaVigente(dia: string): Promise<{ porDia: boolean; origen: string; valor: unknown; updatedAt: string } | { porDia: boolean; origen: null }> {
  const db = getSupabaseAdminClient();
  const d = await db.from('dotacion_dias').select('dia, valor, updated_at').lte('dia', dia).order('dia', { ascending: false }).limit(1).maybeSingle();
  const porDia = !faltaSql(d.error);
  if (d.error && porDia) throw new Error(d.error.message);
  if (d.data) return { porDia, origen: String(d.data.dia), valor: d.data.valor, updatedAt: String(d.data.updated_at) };
  const u = await db.from('dotacion_estado').select('valor, updated_at').eq('clave', CLAVE).maybeSingle();
  if (u.error) throw new Error(u.error.message);
  return u.data ? { porDia, origen: 'unico', valor: u.data.valor, updatedAt: String(u.data.updated_at) } : { porDia, origen: null };
}

const marca = (origen: string, updatedAt: string) => `${origen}|${updatedAt}`;

export async function leerEstadoDotacion(dia = getArgentinaTodayIso()): Promise<DotacionGuardada> {
  try {
    const f = await filaVigente(dia);
    if (f.origen === null) return { disponible: true, porDia: f.porDia, estado: estadoVacio(), actualizado: null };
    return { disponible: true, porDia: f.porDia, estado: normalizar(f.valor), actualizado: marca(f.origen, f.updatedAt) };
  } catch (e) {
    console.error('[dotacion]', (e as Error).message);
    return { disponible: false, porDia: false, estado: estadoVacio(), actualizado: null };
  }
}

/**
 * Guarda el estado completo de `dia`. `base` es la marca de la última versión que vio quien guarda: si otra persona guardó en el medio
 * devuelve `conflicto` y no escribe (la pantalla vuelve a leer y reaplica lo que hizo esa persona). La escritura vuelve a exigir la misma
 * versión, así que dos guardados simultáneos no se pisan.
 */
export async function guardarEstadoDotacion(dia: string, estado: EstadoDotacion, usuario: string, base: string | null): Promise<{ conflicto: true } | { conflicto: false; actualizado: string }> {
  const db = getSupabaseAdminClient();
  const f = await filaVigente(dia);
  if ((f.origen === null ? null : marca(f.origen, f.updatedAt)) !== base) return { conflicto: true };
  if (f.porDia && dia < getArgentinaTodayIso()) {
    // Corrección de un día pasado: el siguiente se fija como estaba, para que no la herede. Si ya tiene fila, queda la suya (23505).
    const s = await db.from('dotacion_dias').insert({ dia: addDaysIso(dia, 1), valor: f.origen === null ? estadoVacio() : f.valor, actualizado_por: 'sistema' });
    if (s.error && s.error.code !== '23505') throw new Error(s.error.message);
  }
  const tabla = f.porDia ? 'dotacion_dias' : 'dotacion_estado';
  const clave = f.porDia ? { dia } : { clave: CLAVE };
  const fila = { valor: estado, actualizado_por: usuario, updated_at: new Date().toISOString() };
  const existe = f.origen === (f.porDia ? dia : 'unico');
  const r = existe
    ? await db.from(tabla).update(fila).match({ ...clave, updated_at: f.updatedAt }).select('updated_at').maybeSingle()
    : await db.from(tabla).insert({ ...clave, ...fila }).select('updated_at').maybeSingle();
  if (r.error?.code === '23505') return { conflicto: true };
  if (r.error) throw new Error(r.error.message);
  if (!r.data) return { conflicto: true };
  return { conflicto: false, actualizado: marca(f.porDia ? dia : 'unico', String(r.data.updated_at)) };
}
