import { getSupabaseAdminClient } from './admin';

export type EstadoAccion = 'pendiente' | 'en_curso' | 'terminada' | 'cancelada';

export interface Accion {
  id: string;
  indicadorId: string;
  texto: string;
  estado: EstadoAccion;
  /** YYYY-MM-DD o null. */
  fecha: string | null;
  creadoPor: string | null;
  actualizadoPor: string | null;
  actualizadoEn: string;
}

const COLS = 'id, indicador_id, texto, estado, fecha, creado_por, actualizado_por, updated_at';
const mapear = (r: Record<string, unknown>): Accion => ({
  id: r.id as string,
  indicadorId: r.indicador_id as string,
  texto: r.texto as string,
  estado: r.estado as EstadoAccion,
  fecha: (r.fecha as string | null) ?? null,
  creadoPor: (r.creado_por as string | null) ?? null,
  actualizadoPor: (r.actualizado_por as string | null) ?? null,
  actualizadoEn: r.updated_at as string,
});

/** Todas las acciones (son pocas: ~35 indicadores). `disponible: false` si la tabla todavía no existe (docs/tablero-central-acciones.sql). */
export async function leerAcciones(): Promise<{ disponible: boolean; acciones: Accion[] }> {
  const { data, error } = await getSupabaseAdminClient().from('tablero_central_acciones').select(COLS).order('created_at', { ascending: true }).limit(5000);
  if (error) {
    console.error('[tablero-central-acciones]', error.message);
    return { disponible: false, acciones: [] };
  }
  return { disponible: true, acciones: (data ?? []).map(mapear) };
}

/** Alta (sin id) o edición (con id) de una acción. */
export async function guardarAccion(
  a: { id?: string; indicadorId: string; texto: string; estado: EstadoAccion; fecha: string | null },
  usuario: string,
): Promise<Accion> {
  const db = getSupabaseAdminClient();
  const ahora = new Date().toISOString();
  const { data, error } = a.id
    ? await db.from('tablero_central_acciones').update({ texto: a.texto, estado: a.estado, fecha: a.fecha, actualizado_por: usuario, updated_at: ahora }).eq('id', a.id).select(COLS).single()
    : await db.from('tablero_central_acciones').insert({ indicador_id: a.indicadorId, texto: a.texto, estado: a.estado, fecha: a.fecha, creado_por: usuario, actualizado_por: usuario }).select(COLS).single();
  if (error) throw new Error(`No se pudo guardar la acción: ${error.message}`);
  return mapear(data);
}

export async function borrarAccion(id: string): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('tablero_central_acciones').delete().eq('id', id);
  if (error) throw new Error(`No se pudo borrar la acción: ${error.message}`);
}
