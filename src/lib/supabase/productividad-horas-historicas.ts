import { getSupabaseAdminClient } from './admin';

export type SectorHist = 'living' | 'colchones' | 'apoyo';
export interface HoraHistorica {
  mes: string;
  sector: SectorHist;
  horas: number;
}

/** Horas fichadas cargadas a mano (reporte de RRHH). `disponible: false` si la tabla todavía no existe (docs/productividad-horas-historicas.sql). */
export async function leerHorasHistoricas(): Promise<{ disponible: boolean; filas: HoraHistorica[] }> {
  const { data, error } = await getSupabaseAdminClient().from('productividad_horas_historicas').select('mes, sector, horas').order('mes').limit(2000);
  if (error) {
    console.error('[productividad-horas-historicas]', error.message);
    return { disponible: false, filas: [] };
  }
  return { disponible: true, filas: (data ?? []).map((r) => ({ mes: r.mes as string, sector: r.sector as SectorHist, horas: Number(r.horas) })) };
}

/** Guarda las horas de un mes: una fila por sector; `null` borra esa fila. */
export async function guardarHorasHistoricas(mes: string, valores: Partial<Record<SectorHist, number | null>>, usuario: string): Promise<void> {
  const db = getSupabaseAdminClient();
  const ahora = new Date().toISOString();
  for (const [sector, horas] of Object.entries(valores) as [SectorHist, number | null][]) {
    const { error } =
      horas === null
        ? await db.from('productividad_horas_historicas').delete().eq('mes', mes).eq('sector', sector)
        : await db.from('productividad_horas_historicas').upsert({ mes, sector, horas, actualizado_por: usuario, updated_at: ahora });
    if (error) throw new Error(`No se pudieron guardar las horas: ${error.message}`);
  }
}
