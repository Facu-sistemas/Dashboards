import { getSupabaseAdminClient } from './admin';

/**
 * Plan del espumador: lo que Mai carga por día (reemplaza las hojas "Plan. Corte Polieter" y la parte manual de "planificacion 2 dias").
 * Una fila = una línea cargada. `origen` dice de dónde viene:
 *   - 'corte'  : bloques que necesita el corte de poliéster de ese día (con el producto y los colchones a modo de referencia)
 *   - 'venta'  : bloques que hay que dejar para vender
 *   - 'agrega' : bloques que se suman a mano al plan
 * Tabla creada a mano en Supabase (no hay migraciones en el repo):
 *
 *   create table espumado_plan (
 *     id bigint generated always as identity primary key,
 *     fecha date not null,                      -- día de producción de colchones al que corresponde el corte
 *     origen text not null check (origen in ('corte', 'venta', 'agrega')),
 *     producto text not null default '',        -- ej. "ESPUMA COMFORT 140x190" (solo informativo)
 *     colchones integer not null default 0 check (colchones >= 0),
 *     tipo text not null,
 *     medida text not null,
 *     bloques integer not null check (bloques > 0),
 *     actualizado_por text,
 *     updated_at timestamptz not null default now()
 *   );
 *   create index espumado_plan_fecha on espumado_plan (fecha);
 *   alter table espumado_plan enable row level security;  -- default-deny, acceso solo vía /api
 *   grant select, insert, update, delete on public.espumado_plan to service_role;
 *   grant usage, select on all sequences in schema public to service_role;
 *
 * Si la tabla no existe, las lecturas devuelven `disponible: false` y la pantalla avisa que no se puede guardar.
 */

export type PlanOrigen = 'corte' | 'venta' | 'agrega';

export interface PlanLinea {
  fecha: string;
  origen: PlanOrigen;
  producto: string;
  colchones: number;
  tipo: string;
  medida: string;
  bloques: number;
}

export async function listarPlan(desde: string, hasta: string): Promise<{ disponible: boolean; lineas: PlanLinea[] }> {
  const { data, error } = await getSupabaseAdminClient()
    .from('espumado_plan')
    .select('fecha, origen, producto, colchones, tipo, medida, bloques')
    .gte('fecha', desde)
    .lte('fecha', hasta)
    .order('id', { ascending: true })
    .limit(5000);
  if (error) {
    console.error('[espumado-plan]', error.message);
    return { disponible: false, lineas: [] };
  }
  return {
    disponible: true,
    lineas: (data ?? []).map((r) => ({
      fecha: String(r.fecha),
      origen: r.origen as PlanOrigen,
      producto: String(r.producto ?? ''),
      colchones: Number(r.colchones),
      tipo: r.tipo as string,
      medida: r.medida as string,
      bloques: Number(r.bloques),
    })),
  };
}

/** Reemplaza todas las líneas de un día por las nuevas: inserta primero y recién después borra las viejas, para no perder nada si falla a mitad. */
export async function guardarPlanDia(fecha: string, lineas: Omit<PlanLinea, 'fecha'>[], usuario: string): Promise<void> {
  const db = getSupabaseAdminClient();
  const { data: viejas, error: eSel } = await db.from('espumado_plan').select('id').eq('fecha', fecha);
  if (eSel) throw new Error(eSel.message);

  if (lineas.length > 0) {
    const { error } = await db.from('espumado_plan').insert(
      lineas.map((l) => ({
        fecha,
        origen: l.origen,
        producto: l.producto,
        colchones: l.colchones,
        tipo: l.tipo,
        medida: l.medida,
        bloques: l.bloques,
        actualizado_por: usuario,
        updated_at: new Date().toISOString(),
      }))
    );
    if (error) throw new Error(error.message);
  }

  const ids = (viejas ?? []).map((r) => r.id as number);
  if (ids.length > 0) {
    const { error } = await db.from('espumado_plan').delete().in('id', ids);
    if (error) throw new Error(error.message);
  }
}
