import { getSupabaseAdminClient } from './admin';
import type { FotoDatos } from '@/lib/odoo/finanzas-credito';

/**
 * Fotos congeladas de Finanzas > Riesgo de crédito (una por día). Tabla creada a mano con docs/finanzas-credito-fotos.sql.
 * Si no existe, la lectura devuelve `disponible: false` y la pantalla avisa.
 */
export interface FotoCredito {
  fecha: string;
  datos: FotoDatos;
  creadoPor: string | null;
  creadaEn: string;
}

export async function leerFotosCredito(): Promise<{ disponible: boolean; fotos: FotoCredito[] }> {
  const { data, error } = await getSupabaseAdminClient()
    .from('finanzas_credito_fotos')
    .select('fecha, datos, creado_por, created_at')
    .order('fecha', { ascending: true })
    .limit(1000);
  if (error) {
    console.error('[finanzas-credito-fotos]', error.message);
    return { disponible: false, fotos: [] };
  }
  return {
    disponible: true,
    fotos: (data ?? []).map((r) => ({ fecha: r.fecha as string, datos: r.datos as FotoDatos, creadoPor: (r.creado_por as string | null) ?? null, creadaEn: r.created_at as string })),
  };
}

/** Alta de la foto del día (reemplaza la del mismo día). */
export async function guardarFotoCredito(fecha: string, datos: FotoDatos, usuario: string) {
  const { error } = await getSupabaseAdminClient().from('finanzas_credito_fotos').upsert({ fecha, datos, creado_por: usuario, created_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return { fecha };
}

export async function borrarFotoCredito(fecha: string) {
  const { error } = await getSupabaseAdminClient().from('finanzas_credito_fotos').delete().eq('fecha', fecha);
  if (error) throw new Error(error.message);
  return { fecha };
}
