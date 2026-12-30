import type { MesEr } from '@/lib/odoo/estado-resultados';
import { faltaSql } from './admin-panel';
import { getSupabaseAdminClient } from './admin';

/** Cierres mensuales del Estado de resultados (tabla er_cierres). Reabrir marca la fila, no la borra: queda como historial. */
export interface InfoCierre {
  por: string;
  en: string;
}

/** Foto vigente del mes, o null si está abierto. Si Supabase falla, tira error: mostrar números en vivo como si fueran los cerrados sería peor. */
export async function leerCierreEr(mes: string): Promise<{ datos: MesEr; cierre: InfoCierre } | null> {
  const { data, error } = await getSupabaseAdminClient().from('er_cierres').select('datos, cerrado_por, cerrado_en').eq('mes', mes).is('reabierto_en', null).maybeSingle();
  // Sin la tabla todavía no hay ningún mes cerrado.
  if (faltaSql(error)) return null;
  if (error) throw new Error(`No se pudo leer el cierre de ${mes}: ${error.message}`);
  return data ? { datos: data.datos as MesEr, cierre: { por: data.cerrado_por as string, en: data.cerrado_en as string } } : null;
}

/** Devuelve false si el mes ya estaba cerrado. */
export async function guardarCierreEr(mes: string, datos: MesEr, usuario: string): Promise<boolean> {
  const { error } = await getSupabaseAdminClient().from('er_cierres').insert({ mes, datos, cerrado_por: usuario });
  if (error?.code === '23505') return false;
  if (faltaSql(error)) throw new Error('Falta crear la tabla er_cierres en Supabase');
  if (error) throw new Error(`No se pudo cerrar el mes: ${error.message}`);
  return true;
}

/** Devuelve false si el mes no estaba cerrado. */
export async function reabrirCierreEr(mes: string, usuario: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdminClient().from('er_cierres').update({ reabierto_por: usuario, reabierto_en: new Date().toISOString() }).eq('mes', mes).is('reabierto_en', null).select('id');
  if (error) throw new Error(`No se pudo reabrir el mes: ${error.message}`);
  return (data ?? []).length > 0;
}
