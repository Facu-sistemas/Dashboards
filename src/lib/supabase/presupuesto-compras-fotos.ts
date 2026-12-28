// Presupuesto de compras de cada mes, congelado antes de que el mes empiece. Tabla: docs/presupuesto-compras-fotos.sql.
import type { LineaPresupuesto } from '@/lib/compras-resumen-calc';
import { getSupabaseAdminClient } from './admin';

export interface FotoPresupuesto {
  mes: string;
  lineas: LineaPresupuesto[];
  tomadaEn: string;
}

export async function leerFotosPresupuesto(): Promise<{ disponible: boolean; fotos: Map<string, FotoPresupuesto> }> {
  const { data, error } = await getSupabaseAdminClient().from('presupuesto_compras_fotos').select('mes, lineas, tomada_en');
  if (error) {
    console.error('[presupuesto-compras-fotos]', error.message);
    return { disponible: false, fotos: new Map() };
  }
  return { disponible: true, fotos: new Map((data ?? []).map((r) => [String(r.mes), { mes: String(r.mes), lineas: r.lineas as LineaPresupuesto[], tomadaEn: String(r.tomada_en) }])) };
}

export async function guardarFotoPresupuesto(mes: string, lineas: LineaPresupuesto[]): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('presupuesto_compras_fotos').upsert({ mes, lineas, tomada_en: new Date().toISOString() }, { onConflict: 'mes' });
  if (error) throw new Error(error.message);
}
