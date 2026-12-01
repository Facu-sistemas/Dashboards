import { getSupabaseAdminClient } from './admin';
import type { CierreSgc, CierresSgc, SeccionSgc, SgcGuardado } from '@/components/calidad/sgc-types';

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

// ---------- cierres mensuales (tabla calidad_sgc_cierres, docs/calidad-sgc-cierres-schema.sql) ----------

/** Lista de cierres con la foto completa. `disponible: false` si la tabla todavía no existe. */
export async function leerCierresSgc(): Promise<CierresSgc> {
  const { data, error } = await getSupabaseAdminClient()
    .from('calidad_sgc_cierres')
    .select('mes, datos, cerrado_por, cerrado_en, automatico, tardio')
    .order('mes', { ascending: true });
  if (error) {
    console.error('[calidad-sgc-cierres]', error.message);
    return { disponible: false, cierres: [] };
  }
  return {
    disponible: true,
    cierres: (data ?? []).map((r) => ({
      mes: r.mes as string,
      datos: r.datos as CierreSgc['datos'],
      cerradoPor: (r.cerrado_por as string | null) ?? null,
      cerradoEn: r.cerrado_en as string,
      automatico: Boolean(r.automatico),
      tardio: Boolean(r.tardio),
    })),
  };
}

/** Saca la foto del tablero tal como está ahora y la guarda como cierre de `mes` (pisa uno anterior del mismo mes). */
export async function cerrarMesSgc(mes: string, opts: { usuario: string; automatico: boolean; tardio: boolean }) {
  const actual = await leerSgc();
  if (!actual.disponible) throw new Error('La tabla calidad_sgc no está disponible');
  const datos: Record<string, unknown> = {};
  for (const [s, v] of Object.entries(actual.secciones)) datos[s] = v.datos;
  const cerradoEn = new Date().toISOString();
  const { error } = await getSupabaseAdminClient().from('calidad_sgc_cierres').upsert({
    mes,
    datos,
    cerrado_por: opts.usuario,
    cerrado_en: cerradoEn,
    automatico: opts.automatico,
    tardio: opts.tardio,
  });
  if (error) throw new Error(error.message);
  return { mes, cerradoEn };
}

export async function existeCierreSgc(mes: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdminClient().from('calidad_sgc_cierres').select('mes').eq('mes', mes).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function guardarSeccionSgc(seccion: SeccionSgc, datos: unknown, usuario: string) {
  const updatedAt = new Date().toISOString();
  const { error } = await getSupabaseAdminClient()
    .from('calidad_sgc')
    .upsert({ seccion, datos, actualizado_por: usuario, updated_at: updatedAt });
  if (error) throw new Error(error.message);
  return { actualizadoPor: usuario, updatedAt };
}
