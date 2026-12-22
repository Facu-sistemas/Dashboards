import { getSupabaseAdminClient } from './admin';

export type EstadoAccion = 'pendiente' | 'en_curso' | 'terminada' | 'cancelada';

export interface Accion {
  id: string;
  indicadorId: string;
  texto: string;
  estado: EstadoAccion;
  /** YYYY-MM-DD o null. */
  fecha: string | null;
  /** Quién se encarga: nombre de un empleado de Odoo o texto libre. */
  responsable: string | null;
  creadoPor: string | null;
  actualizadoPor: string | null;
  actualizadoEn: string;
}

const COLS_BASE = 'id, indicador_id, texto, estado, fecha, creado_por, actualizado_por, updated_at';
const COLS = `${COLS_BASE}, responsable`;
/** 42703 = columna inexistente: la tabla todavía no tiene `responsable` (docs/tablero-central-acciones-responsable.sql). */
const sinColumnaResponsable = (e: { code?: string; message?: string }) => e.code === '42703' || /responsable/i.test(e.message ?? '');
const mapear = (r: Record<string, unknown>): Accion => ({
  id: r.id as string,
  indicadorId: r.indicador_id as string,
  texto: r.texto as string,
  estado: r.estado as EstadoAccion,
  fecha: (r.fecha as string | null) ?? null,
  responsable: (r.responsable as string | null) ?? null,
  creadoPor: (r.creado_por as string | null) ?? null,
  actualizadoPor: (r.actualizado_por as string | null) ?? null,
  actualizadoEn: r.updated_at as string,
});

/** Todas las acciones (son pocas: ~35 indicadores). `disponible: false` si la tabla todavía no existe (docs/tablero-central-acciones.sql). */
export async function leerAcciones(): Promise<{ disponible: boolean; acciones: Accion[] }> {
  const db = getSupabaseAdminClient();
  const leer = (cols: string) => db.from('tablero_central_acciones').select(cols).order('created_at', { ascending: true }).limit(5000);
  let { data, error } = await leer(COLS);
  // Si todavía no se agregó la columna `responsable`, se sigue leyendo sin ella.
  if (error && sinColumnaResponsable(error)) ({ data, error } = await leer(COLS_BASE));
  if (error) {
    console.error('[tablero-central-acciones]', error.message);
    return { disponible: false, acciones: [] };
  }
  return { disponible: true, acciones: ((data ?? []) as unknown as Record<string, unknown>[]).map(mapear) };
}

/** Alta (sin id) o edición (con id) de una acción. */
export async function guardarAccion(
  a: { id?: string; indicadorId: string; texto: string; estado: EstadoAccion; fecha: string | null; responsable: string | null },
  usuario: string,
): Promise<Accion> {
  const db = getSupabaseAdminClient();
  const ahora = new Date().toISOString();
  const intentar = (conResponsable: boolean) => {
    const resp = conResponsable ? { responsable: a.responsable } : {};
    const cols = conResponsable ? COLS : COLS_BASE;
    return a.id
      ? db.from('tablero_central_acciones').update({ texto: a.texto, estado: a.estado, fecha: a.fecha, ...resp, actualizado_por: usuario, updated_at: ahora }).eq('id', a.id).select(cols).single()
      : db.from('tablero_central_acciones').insert({ indicador_id: a.indicadorId, texto: a.texto, estado: a.estado, fecha: a.fecha, ...resp, creado_por: usuario, actualizado_por: usuario }).select(cols).single();
  };
  let { data, error } = await intentar(true);
  if (error && sinColumnaResponsable(error)) {
    // Sin la columna no se puede guardar el responsable: mejor avisar que perderlo en silencio.
    if (a.responsable) throw new Error('Falta agregar la columna "responsable" en Supabase (docs/tablero-central-acciones-responsable.sql).');
    ({ data, error } = await intentar(false));
  }
  if (error || !data) throw new Error(`No se pudo guardar la acción: ${error?.message ?? 'sin datos'}`);
  return mapear(data as unknown as Record<string, unknown>);
}

export async function borrarAccion(id: string): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('tablero_central_acciones').delete().eq('id', id);
  if (error) throw new Error(`No se pudo borrar la acción: ${error.message}`);
}
