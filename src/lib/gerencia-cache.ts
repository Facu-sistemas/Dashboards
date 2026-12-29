import { QueryClient, dehydrate, type DehydratedState, type QueryKey } from '@tanstack/react-query';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * Última respuesta de cada pestaña de Gerencia General, en la tabla `tablero_central_cache` de Supabase (claves `ger:...`, no terminan
 * en ":YYYY-MM" para no mezclarse con las del tablero). La página se pinta al instante con eso y el navegador vuelve a pedir a Odoo por
 * detrás. Si no hay nada guardado (o falla Supabase), la pestaña carga como siempre desde el navegador.
 * Al cambiar la forma de un dato hay que subir VERSION. En local se guarda aparte para no pisar lo que ve producción.
 */
const VERSION = 1;
const clave = (nombre: string) => `ger:${import.meta.env.DEV ? 'dev:' : ''}${VERSION}:${nombre}`;

export async function guardarUltimo<T>(nombre: string, datos: T): Promise<T> {
  try {
    const { error } = await getSupabaseAdminClient()
      .from('tablero_central_cache')
      .upsert({ clave: clave(nombre), datos, calculado_en: new Date().toISOString() }, { onConflict: 'clave' });
    if (error) console.error('[gerencia-cache]', error.message);
  } catch (err) {
    console.error('[gerencia-cache]', err);
  }
  return datos;
}

/**
 * Para las pantallas cuyo dato es muy grande para viajar dentro de la página: la misma ruta de la API, con `?guardado=1`, devuelve al
 * instante lo último calculado (`useApiQuery(..., { guardado: true })`); sin ese parámetro calcula en vivo y lo guarda.
 * Va después del control de permisos de la ruta. `nombre` null = esta combinación de filtros no se guarda.
 */
export async function conGuardado<T>(url: URL, nombre: string | null, calcular: () => Promise<T>) {
  if (url.searchParams.get('guardado') !== '1') {
    const datos = await calcular();
    return nombre ? guardarUltimo(nombre, datos) : datos;
  }
  return { guardado: nombre ? await leerGuardado<T>(nombre) : null };
}

/** Lo último guardado con ese nombre y cuándo se calculó, o null. */
export async function leerGuardado<T>(nombre: string): Promise<{ datos: T; t: number } | null> {
  try {
    const { data } = await getSupabaseAdminClient().from('tablero_central_cache').select('datos, calculado_en').eq('clave', clave(nombre)).maybeSingle();
    return data ? { datos: data.datos as T, t: Date.parse(data.calculado_en as string) } : null;
  } catch (err) {
    console.error('[gerencia-cache]', err);
    return null;
  }
}

/** Estado de react-query sembrado con lo último guardado, con su fecha real: al estar vencido, el cliente lo refresca solo. */
export async function estadoGuardado(consultas: { queryKey: QueryKey; nombre: string }[]): Promise<DehydratedState> {
  const queryClient = new QueryClient();
  try {
    const { data } = await getSupabaseAdminClient()
      .from('tablero_central_cache')
      .select('clave, datos, calculado_en')
      .in('clave', consultas.map((c) => clave(c.nombre)));
    for (const c of consultas) {
      const fila = data?.find((f) => f.clave === clave(c.nombre));
      if (fila) queryClient.setQueryData(c.queryKey, fila.datos, { updatedAt: Date.parse(fila.calculado_en as string) });
    }
  } catch (err) {
    console.error('[gerencia-cache]', err);
  }
  return dehydrate(queryClient);
}
