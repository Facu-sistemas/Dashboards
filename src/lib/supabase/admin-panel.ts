import type { APIContext, APIRoute } from 'astro';
import { jsonResponse } from '@/lib/api-helpers';
import type { CambioHistorial, ConfigWeb, CorridaCron, Presencia, UsoPestana } from '@/lib/admin-tipos';
import { getSupabaseAdminClient } from './admin';

/**
 * Datos de Administración (docs/administracion-dev.sql). Las escrituras de registro (historial, latido, crons) nunca rompen
 * lo que están registrando: si falta la tabla o Supabase falla, se avisa en el log y se sigue.
 */

/** La tabla o la función todavía no existe: falta correr el SQL. */
export const faltaSql = (error: { code?: string } | null) => !!error && ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code ?? '');

export function soloDev(context: Pick<APIContext, 'locals'>): Response | null {
  return context.locals.usuario?.rol === 'dev' ? null : jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
}

export async function registrarCambio(actor: string, accion: string, cuenta: string, detalle = ''): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('admin_historial').insert({ actor, accion, cuenta, detalle });
  if (error) console.error('[admin historial]', error.message);
}

export async function listHistorial(): Promise<CambioHistorial[] | null> {
  const { data, error } = await getSupabaseAdminClient().from('admin_historial').select('*').order('en', { ascending: false }).limit(300);
  if (faltaSql(error)) return null;
  if (error) throw new Error(error.message);
  return data as CambioHistorial[];
}

export async function registrarLatido(userId: string, username: string, ruta: string, contar: boolean): Promise<void> {
  const { error } = await getSupabaseAdminClient().rpc('registrar_latido', { p_user: userId, p_username: username, p_ruta: ruta, p_contar: contar });
  if (error && !faltaSql(error)) console.error('[latido]', error.message);
}

export async function listPresencia(): Promise<Presencia[] | null> {
  const { data, error } = await getSupabaseAdminClient().from('presencia').select('user_id, ruta, visto_en');
  if (faltaSql(error)) return null;
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({ userId: p.user_id, ruta: p.ruta, vistoEn: p.visto_en }));
}

export async function getUsoPestanas(dias: number): Promise<UsoPestana[] | null> {
  const { data, error } = await getSupabaseAdminClient().rpc('uso_pestanas_resumen', { p_dias: dias });
  if (faltaSql(error)) return null;
  if (error) throw new Error(error.message);
  return ((data ?? []) as UsoPestana[]).map((u) => ({ ...u, visitas: Number(u.visitas) }));
}

// ---------- Cartel y mantenimiento ----------
// Se lee en cada página: memoria de 30 s por servidor. Si Supabase falla, vale lo último que se leyó.
const CONFIG_TTL_MS = 30_000;
let config: ConfigWeb = { cartel: null, mantenimiento: {} };
let configVence = 0;
let configEnCurso: Promise<ConfigWeb> | null = null;

export async function getConfigWeb(fresca = false): Promise<ConfigWeb> {
  if (!fresca && Date.now() < configVence) return config;
  configEnCurso ??= (async () => {
    try {
      const { data, error } = await getSupabaseAdminClient().from('config_web').select('clave, valor').abortSignal(AbortSignal.timeout(3_000)); // se espera en cada página: que un corte no la cuelgue
      if (error) {
        if (!faltaSql(error)) console.error('[config web]', error.message);
      } else {
        const de = (clave: string) => data.find((f) => f.clave === clave)?.valor;
        config = { cartel: de('cartel') ?? null, mantenimiento: de('mantenimiento') ?? {} };
      }
    } catch (err) {
      console.error('[config web]', err);
    }
    configVence = Date.now() + CONFIG_TTL_MS;
    configEnCurso = null;
    return config;
  })();
  return configEnCurso;
}

export async function guardarConfigWeb<K extends keyof ConfigWeb>(clave: K, valor: ConfigWeb[K], actor: string): Promise<void> {
  const tabla = getSupabaseAdminClient().from('config_web');
  const { error } =
    valor === null
      ? await tabla.delete().eq('clave', clave)
      : await tabla.upsert({ clave, valor, actualizado_por: actor, actualizado_en: new Date().toISOString() });
  if (error) throw new Error(faltaSql(error) ? 'Falta correr docs/administracion-dev.sql en Supabase.' : error.message);
  configVence = 0;
}

// ---------- Crons ----------
export async function listCorridas(): Promise<CorridaCron[] | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from('cron_corridas')
    .select('cron, inicio, fin, ok, detalle')
    .order('inicio', { ascending: false })
    .limit(60);
  if (faltaSql(error)) return null;
  if (error) throw new Error(error.message);
  return data as CorridaCron[];
}

/** Envuelve un cron para dejar registrado cuándo corrió y cómo terminó. Los pedidos sin la clave no se registran. */
export function conRegistro(cron: string, handler: APIRoute): APIRoute {
  return async (context) => {
    const secreto = import.meta.env.CRON_SECRET ?? process.env.CRON_SECRET;
    if (!secreto || context.request.headers.get('authorization') !== `Bearer ${secreto}`) return handler(context);

    const tabla = () => getSupabaseAdminClient().from('cron_corridas');
    let id: number | null = null;
    try {
      const { data, error } = await tabla().insert({ cron }).select('id').single();
      if (error) console.error('[cron registro]', error.message);
      id = data?.id ?? null;
    } catch (err) {
      console.error('[cron registro]', err);
    }

    const cerrar = async (ok: boolean, detalle: string) => {
      if (id === null) return;
      try {
        const { error } = await tabla().update({ fin: new Date().toISOString(), ok, detalle: detalle.slice(0, 500) }).eq('id', id);
        if (error) console.error('[cron registro]', error.message);
      } catch (err) {
        console.error('[cron registro]', err);
      }
    };
    try {
      const res = await handler(context);
      await cerrar(res.ok, await res.clone().text());
      return res;
    } catch (err) {
      await cerrar(false, String(err));
      throw err;
    }
  };
}

/** Lo llama el cron de limpieza: el uso se guarda 180 días y las corridas 90. El historial de permisos no se borra. */
export async function limpiarRegistros(): Promise<void> {
  const admin = getSupabaseAdminClient();
  const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
  const res = await Promise.all([
    admin.from('uso_pestanas').delete().lt('dia', hace(180).slice(0, 10)),
    admin.from('cron_corridas').delete().lt('inicio', hace(90)),
  ]);
  for (const { error } of res) if (error) console.error('[limpieza de registros]', error.message);
}
