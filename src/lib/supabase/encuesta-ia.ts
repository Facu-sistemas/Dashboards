import { getSupabaseAdminClient } from './admin';
import type { EncuestaIa, RespuestasIa } from '@/components/test/encuesta-ia-types';

/**
 * Encuesta de uso de IA (Test > Encuesta IA). Tabla creada a mano con
 * docs/encuesta-ia-schema.sql; si no existe, `disponible: false`.
 */
export async function leerEncuestasIa(): Promise<{ disponible: boolean; encuestas: EncuestaIa[] }> {
  const { data, error } = await getSupabaseAdminClient()
    .from('encuesta_ia')
    .select('empleado_id, empleado_nombre, departamento, respuestas, encuestador, updated_at')
    .order('empleado_nombre');
  if (error) {
    console.error('[encuesta-ia]', error.message);
    return { disponible: false, encuestas: [] };
  }
  return {
    disponible: true,
    encuestas: (data ?? []).map((r) => ({
      empleadoId: r.empleado_id as number,
      empleadoNombre: r.empleado_nombre as string,
      departamento: (r.departamento as string | null) ?? null,
      respuestas: r.respuestas as RespuestasIa,
      encuestador: (r.encuestador as string | null) ?? null,
      updatedAt: r.updated_at as string,
    })),
  };
}

export async function guardarEncuestaIa(e: {
  empleadoId: number;
  empleadoNombre: string;
  departamento: string | null;
  respuestas: RespuestasIa;
  encuestador: string;
}) {
  const { error } = await getSupabaseAdminClient().from('encuesta_ia').upsert({
    empleado_id: e.empleadoId,
    empleado_nombre: e.empleadoNombre,
    departamento: e.departamento,
    respuestas: e.respuestas,
    encuestador: e.encuestador,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function borrarEncuestaIa(empleadoId: number) {
  const { error } = await getSupabaseAdminClient().from('encuesta_ia').delete().eq('empleado_id', empleadoId);
  if (error) throw new Error(error.message);
  return { ok: true };
}
