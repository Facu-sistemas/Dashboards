import { getSupabaseAdminClient } from './admin';

export interface UsoTabla {
  tabla: string;
  bytes: number;
  filas: number;
}

export interface UsoStorageBucket {
  bucket: string;
  bytes: number;
  archivos: number;
}

export interface UsoBaseDatos {
  /** false si la función SQL todavía no existe en Supabase. */
  disponible: boolean;
  dbBytes: number;
  limiteDbBytes: number;
  tablas: UsoTabla[];
  storage: UsoStorageBucket[];
  limiteStorageBytes: number;
}

const MB = 1024 * 1024;

function limiteMb(valor: string | undefined, porDefecto: number): number {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
}

/** Límites del plan: configurables por env (SUPABASE_DB_LIMIT_MB / SUPABASE_STORAGE_LIMIT_MB). Free: 500 MB y 1 GB. */
export async function getUsoBaseDatos(): Promise<UsoBaseDatos> {
  const limiteDbBytes = limiteMb(import.meta.env.SUPABASE_DB_LIMIT_MB, 500) * MB;
  const limiteStorageBytes = limiteMb(import.meta.env.SUPABASE_STORAGE_LIMIT_MB, 1024) * MB;

  const { data, error } = await getSupabaseAdminClient().rpc('uso_base_datos');
  if (error) {
    // PGRST202 = función no encontrada en el schema cache; 42883 = undefined_function.
    if (error.code === 'PGRST202' || error.code === '42883') {
      return { disponible: false, dbBytes: 0, limiteDbBytes, tablas: [], storage: [], limiteStorageBytes };
    }
    throw new Error(`uso_base_datos: ${error.message}`);
  }
  const d = data as { dbBytes: number; tablas: UsoTabla[]; storage: UsoStorageBucket[] };
  return {
    disponible: true,
    dbBytes: Number(d.dbBytes),
    limiteDbBytes,
    tablas: (d.tablas ?? []).map((t) => ({ ...t, bytes: Number(t.bytes), filas: Number(t.filas) })),
    storage: (d.storage ?? []).map((s) => ({ ...s, bytes: Number(s.bytes), archivos: Number(s.archivos) })),
    limiteStorageBytes,
  };
}
