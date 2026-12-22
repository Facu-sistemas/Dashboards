import { getSupabaseAdminClient } from './admin';

/**
 * Máquinas críticas de Mantenimiento (Planta). La tabla se crea con docs/mantenimiento-maquinas-criticas.sql.
 * Si no existe, la lectura devuelve `disponible: false` y la pestaña avisa que no se puede guardar.
 */

export interface CriticaGuardada {
  equipoId: number;
  nombre: string;
  sector: string;
}

export async function getCriticas(): Promise<{ disponible: boolean; criticas: CriticaGuardada[] }> {
  const { data, error } = await getSupabaseAdminClient().from('mantenimiento_maquinas_criticas').select('equipo_id, equipo_nombre, sector');
  if (error) {
    console.error('[mantenimiento-criticas]', error.message);
    return { disponible: false, criticas: [] };
  }
  return { disponible: true, criticas: (data ?? []).map((r) => ({ equipoId: Number(r.equipo_id), nombre: String(r.equipo_nombre), sector: String(r.sector ?? '') })) };
}

export async function marcarCritica(c: CriticaGuardada, usuario: string): Promise<void> {
  const { error } = await getSupabaseAdminClient()
    .from('mantenimiento_maquinas_criticas')
    .upsert({ equipo_id: c.equipoId, equipo_nombre: c.nombre, sector: c.sector, actualizado_por: usuario, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function desmarcarCritica(equipoId: number): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('mantenimiento_maquinas_criticas').delete().eq('equipo_id', equipoId);
  if (error) throw new Error(error.message);
}
