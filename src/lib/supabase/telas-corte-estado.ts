import { getSupabaseAdminClient } from './admin';

/**
 * Estado compartido del tab Producción > Telas cortadas: la lista de cortes en stock (editable) y lo que se gestionó de cada línea de venta.
 * Una sola fila (id = 1) con todo en `datos`. Tabla creada a mano en Supabase con docs/telas-corte-schema.sql. Si no existe, la pantalla usa la
 * lista de la planilla y guarda solo en el navegador, y lo avisa.
 */
export interface TelasGuardado {
  datos: unknown;
  actualizadoPor: string | null;
  /** Marca de la última escritura: el cliente la devuelve al guardar para no pisar lo que cargó otra persona. */
  actualizadoEn: string;
}

export async function leerTelasCorte(): Promise<{ disponible: boolean; guardado: TelasGuardado | null }> {
  const { data, error } = await getSupabaseAdminClient().from('telas_corte_estado').select('datos, actualizado_por, updated_at').eq('id', 1).maybeSingle();
  if (error) {
    console.error('[telas-corte-estado]', error.message);
    return { disponible: false, guardado: null };
  }
  return { disponible: true, guardado: data ? { datos: data.datos, actualizadoPor: data.actualizado_por, actualizadoEn: data.updated_at } : null };
}

/** Guarda el estado. Si `base` no coincide con lo que hay (otra persona guardó en el medio) devuelve `conflicto` y no escribe. */
export async function guardarTelasCorte(datos: unknown, usuario: string, base: string | null): Promise<{ conflicto: true } | { conflicto: false; actualizadoEn: string }> {
  const db = getSupabaseAdminClient();
  const { data: actual, error: eSel } = await db.from('telas_corte_estado').select('updated_at').eq('id', 1).maybeSingle();
  if (eSel) throw new Error(eSel.message);
  if (actual && actual.updated_at !== base) return { conflicto: true };
  const ahora = new Date().toISOString();
  const { error } = await db.from('telas_corte_estado').upsert({ id: 1, datos, actualizado_por: usuario, updated_at: ahora });
  if (error) throw new Error(error.message);
  return { conflicto: false, actualizadoEn: ahora };
}
