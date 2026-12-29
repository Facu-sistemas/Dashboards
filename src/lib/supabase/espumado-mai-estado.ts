import { getSupabaseAdminClient } from './admin';

/**
 * Estado compartido de la pestaña de prueba «Espumado (Mai)»: lo que se carga en la web (producción, transferencias, conteos físicos),
 * el stock ideal elegido, el plan del espumador y el seguimiento de pedidos de block. Una sola fila (id = 1) con todo en `datos`.
 * Tabla creada a mano en Supabase con docs/espumado-mai-schema.sql. Si no existe, la pantalla cae a guardar en el navegador y lo avisa.
 */
export interface EspumadoMaiGuardado {
  datos: unknown;
  actualizadoPor: string | null;
  /** Marca de la última escritura: el cliente la devuelve al guardar para no pisar lo que cargó otra persona. */
  actualizadoEn: string;
}

/** Supabase devuelve la marca como «…+00:00» y acá se guarda como «…Z»: se comparan como instantes, no como texto. */
function mismoInstante(a: string | null, b: string | null): boolean {
  if (!a || !b) return a === b;
  return new Date(a).getTime() === new Date(b).getTime();
}

export async function leerEspumadoMai(): Promise<{ disponible: boolean; guardado: EspumadoMaiGuardado | null }> {
  const { data, error } = await getSupabaseAdminClient().from('espumado_mai_estado').select('datos, actualizado_por, updated_at').eq('id', 1).maybeSingle();
  if (error) {
    console.error('[espumado-mai-estado]', error.message);
    return { disponible: false, guardado: null };
  }
  return { disponible: true, guardado: data ? { datos: data.datos, actualizadoPor: data.actualizado_por, actualizadoEn: data.updated_at } : null };
}

/** Guarda el estado. Si `base` no coincide con lo que hay (otra persona guardó en el medio) devuelve `conflicto` y no escribe. */
export async function guardarEspumadoMai(datos: unknown, usuario: string, base: string | null): Promise<{ conflicto: true } | { conflicto: false; actualizadoEn: string }> {
  const db = getSupabaseAdminClient();
  const { data: actual, error: eSel } = await db.from('espumado_mai_estado').select('updated_at').eq('id', 1).maybeSingle();
  if (eSel) throw new Error(eSel.message);
  if (actual && !mismoInstante(actual.updated_at, base)) return { conflicto: true };
  const ahora = new Date().toISOString();
  const { error } = await db.from('espumado_mai_estado').upsert({ id: 1, datos, actualizado_por: usuario, updated_at: ahora });
  if (error) throw new Error(error.message);
  return { conflicto: false, actualizadoEn: ahora };
}
