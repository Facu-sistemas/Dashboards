import { getSupabaseAdminClient } from './admin';
import type { ExcepcionTipo } from '@/lib/rrhh-horas-extras-reglas';

/**
 * Datos manuales de RRHH > Horas extras (plan, parte C). No toca Odoo.
 *  - `rrhh_horas_extras_excepciones`: atributo del legajo ("no cobra" / "solo sábados"), por hr.employee.id.
 *  - `rrhh_horas_extras_pago`: ajuste de "a pagar" por persona y quincena; sin fila, a pagar = calculado.
 * El SQL está en `docs/rrhh-horas-extras.sql` y se corre a mano en Supabase. RLS default-deny: solo se accede por acá, desde
 * el servidor. Lectura tolerante: si las tablas no existen, la pestaña muestra el cálculo sin excepciones ni ajustes y avisa.
 */

const TABLA_EXCEPCIONES = 'rrhh_horas_extras_excepciones';
const TABLA_PAGO = 'rrhh_horas_extras_pago';

export const TIPOS_EXCEPCION = ['no_cobra', 'solo_sabados'] as const;

export interface Excepcion {
  tipo: ExcepcionTipo;
  motivo: string | null;
  por: string;
  en: string;
}

export interface AjustePago {
  aPagar: number;
  calculadoAlGuardar: number;
  motivo: string;
  por: string;
  en: string;
}

export async function leerExcepciones(): Promise<{ disponible: boolean; porEmpleado: Map<number, Excepcion> }> {
  try {
    const { data, error } = await getSupabaseAdminClient().from(TABLA_EXCEPCIONES).select('empleado_id, tipo, motivo, cargado_por, cargado_en');
    if (error) throw new Error(error.message);
    const porEmpleado = new Map<number, Excepcion>();
    for (const r of data ?? []) {
      if (!TIPOS_EXCEPCION.includes(r.tipo)) continue;
      porEmpleado.set(Number(r.empleado_id), { tipo: r.tipo as ExcepcionTipo, motivo: (r.motivo as string | null) ?? null, por: r.cargado_por as string, en: r.cargado_en as string });
    }
    return { disponible: true, porEmpleado };
  } catch (err) {
    console.warn('[rrhh-horas-extras] no se pudieron leer las excepciones:', err instanceof Error ? err.message : err);
    return { disponible: false, porEmpleado: new Map() };
  }
}

export async function leerPagos(desde: string, hasta: string): Promise<{ disponible: boolean; porEmpleado: Map<number, AjustePago> }> {
  try {
    const { data, error } = await getSupabaseAdminClient()
      .from(TABLA_PAGO)
      .select('empleado_id, a_pagar, calculado_al_guardar, motivo, cargado_por, cargado_en')
      .eq('desde', desde)
      .eq('hasta', hasta);
    if (error) throw new Error(error.message);
    const porEmpleado = new Map<number, AjustePago>();
    for (const r of data ?? []) {
      porEmpleado.set(Number(r.empleado_id), {
        aPagar: Number(r.a_pagar),
        calculadoAlGuardar: Number(r.calculado_al_guardar),
        motivo: r.motivo as string,
        por: r.cargado_por as string,
        en: r.cargado_en as string,
      });
    }
    return { disponible: true, porEmpleado };
  } catch (err) {
    console.warn('[rrhh-horas-extras] no se pudieron leer los ajustes de a pagar:', err instanceof Error ? err.message : err);
    return { disponible: false, porEmpleado: new Map() };
  }
}

/** Pone o saca (tipo null) la excepción de un legajo. */
export async function guardarExcepcion(p: { empleadoId: number; tipo: ExcepcionTipo | null; motivo: string | null; usuario: string }): Promise<void> {
  const tabla = getSupabaseAdminClient().from(TABLA_EXCEPCIONES);
  if (p.tipo === null) {
    const { error } = await tabla.delete().eq('empleado_id', p.empleadoId);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await tabla.upsert(
    { empleado_id: p.empleadoId, tipo: p.tipo, motivo: p.motivo, cargado_por: p.usuario, cargado_en: new Date().toISOString() },
    { onConflict: 'empleado_id' }
  );
  if (error) throw new Error(error.message);
}

/** Guarda el ajuste de a pagar, o lo borra (aPagar null: vuelve al calculado). */
export async function guardarPago(p: {
  desde: string;
  hasta: string;
  empleadoId: number;
  aPagar: number | null;
  calculado: number;
  motivo: string | null;
  usuario: string;
}): Promise<void> {
  const tabla = getSupabaseAdminClient().from(TABLA_PAGO);
  if (p.aPagar === null) {
    const { error } = await tabla.delete().eq('desde', p.desde).eq('hasta', p.hasta).eq('empleado_id', p.empleadoId);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await tabla.upsert(
    {
      desde: p.desde,
      hasta: p.hasta,
      empleado_id: p.empleadoId,
      a_pagar: p.aPagar,
      calculado_al_guardar: p.calculado,
      motivo: p.motivo ?? '',
      cargado_por: p.usuario,
      cargado_en: new Date().toISOString(),
    },
    { onConflict: 'desde,hasta,empleado_id' }
  );
  if (error) throw new Error(error.message);
}
