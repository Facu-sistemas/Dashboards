import { getSupabaseAdminClient } from './admin';
import type { HorarioCargado, Horarios } from '@/lib/rrhh-horario';

/**
 * Horarios distintos al de planta, cargados en RRHH > Administración. No toca Odoo. La tabla se crea a mano en el SQL editor de Supabase.
 * RLS default-deny: solo se accede por acá, desde el servidor.
 *
 *   create table if not exists public.rrhh_horarios (
 *     empleado_id integer not null,                                      -- hr.employee.id en Odoo
 *     desde date not null,                                               -- primer día en que vale
 *     entrada text not null check (entrada ~ '^[0-2][0-9]:[0-5][0-9]$'), -- la salida es entrada + 8:18
 *     empleado_nombre text,                                              -- solo de referencia
 *     cargado_por text not null,
 *     cargado_en timestamptz not null default now(),
 *     primary key (empleado_id, desde)
 *   );
 *   alter table public.rrhh_horarios enable row level security;
 *   revoke all on public.rrhh_horarios from anon, authenticated;
 *   grant all on public.rrhh_horarios to service_role;
 */
const TABLA = 'rrhh_horarios';

/** Tolerante: si la tabla no existe o falla la lectura, todos quedan con el horario de planta (como antes) y `disponible` es false. */
export async function leerHorarios(): Promise<{ disponible: boolean; porEmpleado: Horarios }> {
  try {
    const { data, error } = await getSupabaseAdminClient().from(TABLA).select('empleado_id, desde, entrada').order('desde');
    if (error) throw new Error(error.message);
    const porEmpleado = new Map<number, HorarioCargado[]>();
    for (const r of data ?? []) {
      const id = Number(r.empleado_id);
      porEmpleado.set(id, [...(porEmpleado.get(id) ?? []), { desde: String(r.desde), entrada: String(r.entrada) }]);
    }
    return { disponible: true, porEmpleado };
  } catch (err) {
    console.warn('[rrhh-horarios] no se pudieron leer los horarios, se usa el de planta:', err instanceof Error ? err.message : err);
    return { disponible: false, porEmpleado: new Map() };
  }
}

/** `entrada` null borra el horario cargado con esa fecha. */
export async function guardarHorario(h: { empleadoId: number; empleadoNombre: string; desde: string; entrada: string | null; usuario: string }): Promise<void> {
  const tabla = getSupabaseAdminClient().from(TABLA);
  const { error } =
    h.entrada === null
      ? await tabla.delete().eq('empleado_id', h.empleadoId).eq('desde', h.desde)
      : await tabla.upsert(
          { empleado_id: h.empleadoId, desde: h.desde, entrada: h.entrada, empleado_nombre: h.empleadoNombre, cargado_por: h.usuario, cargado_en: new Date().toISOString() },
          { onConflict: 'empleado_id,desde' }
        );
  if (error) throw new Error(error.message);
}
