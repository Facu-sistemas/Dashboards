import { getSupabaseAdminClient } from './admin';
import type { Auditoria, S5Guardado } from '@/components/calidad/s5-calc';

/**
 * Tablero "5S" de Gestión de Calidad: una fila por auditoría (interior = área de planta, exterior = sector del predio).
 * Tabla creada a mano con docs/calidad-5s-schema.sql. Si no existe, la lectura devuelve `disponible: false`.
 */
const COLS = 'id, tipo, area, fecha, auditor, responsable, puntajes, manual, observaciones';

export async function leer5s(): Promise<S5Guardado> {
  const { data, error } = await getSupabaseAdminClient()
    .from('calidad_5s_auditorias')
    .select(COLS)
    .order('fecha', { ascending: true })
    .limit(5000);
  if (error) {
    console.error('[calidad-5s]', error.message);
    return { disponible: false, auditorias: [] };
  }
  return {
    disponible: true,
    auditorias: (data ?? []).map((r) => ({
      id: r.id as string,
      tipo: r.tipo as Auditoria['tipo'],
      area: r.area as string,
      fecha: r.fecha as string,
      auditor: (r.auditor as string) ?? '',
      responsable: (r.responsable as string) ?? '',
      puntajes: (r.puntajes as Auditoria['puntajes']) ?? {},
      manual: r.manual === null ? null : Number(r.manual),
      observaciones: (r.observaciones as string) ?? '',
    })),
  };
}

/** Alta o edición (upsert por id). */
export async function guardarAuditoria5s(a: Auditoria, usuario: string) {
  const { error } = await getSupabaseAdminClient()
    .from('calidad_5s_auditorias')
    .upsert({ ...a, creado_por: usuario, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return { id: a.id };
}

export async function borrarAuditoria5s(id: string) {
  const { error } = await getSupabaseAdminClient().from('calidad_5s_auditorias').delete().eq('id', id);
  if (error) throw new Error(error.message);
  return { id };
}
