import { getSupabaseAdminClient } from './admin';
import type { SeccionSgc, SgcGuardado } from '@/components/calidad/sgc-types';

/**
 * Tablero "Sistema de Gestión (ISO 9001)" de Gestión de Calidad: una fila por sección
 * (general, colchones, hallazgos, acciones, recall, procedimientos) con el documento entero
 * en jsonb. Tabla creada a mano con docs/calidad-sgc-schema.sql. Si no existe, la lectura
 * devuelve `disponible: false` y la pantalla avisa que los cambios no se guardan.
 */
export async function leerSgc(): Promise<SgcGuardado> {
  const { data, error } = await getSupabaseAdminClient()
    .from('calidad_sgc')
    .select('seccion, datos, actualizado_por, updated_at');
  if (error) {
    console.error('[calidad-sgc]', error.message);
    return { disponible: false, secciones: {} };
  }
  const secciones: SgcGuardado['secciones'] = {};
  for (const r of data ?? []) {
    secciones[r.seccion as SeccionSgc] = {
      datos: r.datos,
      actualizadoPor: (r.actualizado_por as string | null) ?? null,
      updatedAt: r.updated_at as string,
    };
  }
  return { disponible: true, secciones };
}

export async function guardarSeccionSgc(seccion: SeccionSgc, datos: unknown, usuario: string) {
  const updatedAt = new Date().toISOString();
  const { error } = await getSupabaseAdminClient()
    .from('calidad_sgc')
    .upsert({ seccion, datos, actualizado_por: usuario, updated_at: updatedAt });
  if (error) throw new Error(error.message);
  return { actualizadoPor: usuario, updatedAt };
}
