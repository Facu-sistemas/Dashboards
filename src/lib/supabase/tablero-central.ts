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
