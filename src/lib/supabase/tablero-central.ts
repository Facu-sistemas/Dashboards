import { getSupabaseAdminClient } from './admin';
import type { ValoresMes } from '../tablero-central/calcular';

export interface CierreTablero {
  mes: string;
  datos: ValoresMes;
  cerradoPor: string | null;
  cerradoEn: string;
  automatico: boolean;
}

/** Fotos mensuales del Tablero central (tabla tablero_central_cierres, docs/tablero-central-schema.sql). `disponible: false` si todavía no existe. */
export async function leerCierresTablero(): Promise<{ disponible: boolean; cierres: CierreTablero[] }> {
  const { data, error } = await getSupabaseAdminClient()
    .from('tablero_central_cierres')
    .select('mes, datos, cerrado_por, cerrado_en, automatico')
    .order('mes', { ascending: true });
  if (error) {
    console.error('[tablero-central-cierres]', error.message);
    return { disponible: false, cierres: [] };
  }
  return {
    disponible: true,
    cierres: (data ?? []).map((r) => ({
      mes: r.mes as string,
      datos: r.datos as ValoresMes,
      cerradoPor: (r.cerrado_por as string | null) ?? null,
      cerradoEn: r.cerrado_en as string,
      automatico: r.automatico === true,
    })),
  };
}

export async function guardarCierreTablero(mes: string, datos: ValoresMes, opts: { usuario: string; automatico: boolean }): Promise<void> {
  const { error } = await getSupabaseAdminClient()
    .from('tablero_central_cierres')
    .upsert({ mes, datos, cerrado_por: opts.usuario, cerrado_en: new Date().toISOString(), automatico: opts.automatico }, { onConflict: 'mes' });
  if (error) throw new Error(`No se pudo guardar la foto del tablero: ${error.message}`);
}

/**
 * Actualiza solo algunos indicadores dentro de la foto de un mes ya guardada: el resto de la foto y quién/cuándo la cerró no se tocan.
 * Devuelve lo que había antes de esos indicadores, o `null` si el mes no tiene foto (no se crea una).
 */
export async function actualizarIndicadoresCierre(mes: string, nuevos: ValoresMes): Promise<ValoresMes | null> {
  const db = getSupabaseAdminClient();
  const { data, error } = await db.from('tablero_central_cierres').select('datos').eq('mes', mes).maybeSingle();
  if (error) throw new Error(`No se pudo leer la foto del tablero: ${error.message}`);
  if (!data) return null;
  const datos = (data.datos ?? {}) as ValoresMes;
  const antes: ValoresMes = {};
  for (const id of Object.keys(nuevos)) antes[id] = datos[id] ?? { valor: null };
  const { error: errUp } = await db.from('tablero_central_cierres').update({ datos: { ...datos, ...nuevos } }).eq('mes', mes);
  if (errUp) throw new Error(`No se pudo actualizar la foto del tablero: ${errUp.message}`);
  return antes;
}
