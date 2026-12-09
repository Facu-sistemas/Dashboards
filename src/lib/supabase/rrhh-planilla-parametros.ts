import { getSupabaseAdminClient } from './admin';

/**
 * Parámetros de la quincena que RRHH carga a mano en RRHH > Planilla (punto 4.8 del pipeline con RRHH): total de horas,
 * feriados y días de viático. Valen para toda la columna (empleado_id = 0) y se pueden pisar por persona (empleado_id =
 * hr.employee.id). Además, solo por persona, se ajustan el presentismo y las horas normales (M3 de la devolución de la EXPORTA).
 * Todo ajuste por persona lleva un motivo. Lo que no esté cargado sale del cálculo de Odoo. No toca Odoo.
 *
 * Tabla `rrhh_planilla_parametros`: se crea a mano en el SQL editor de Supabase (no hay migraciones en el repo). RLS
 * default-deny: único acceso vía estas funciones desde /api routes y el servidor, mismo patrón que rrhh-novedades-descartadas.ts.
 *
 *   create table if not exists public.rrhh_planilla_parametros (
 *     desde date not null,
 *     hasta date not null,
 *     empleado_id integer not null default 0,     -- 0 = toda la columna; si no, hr.employee.id
 *     campo text not null check (campo in ('totalHs', 'feriadosHs', 'viaticoDias')),
 *     valor numeric not null check (valor >= 0),
 *     cargado_por text not null,
 *     cargado_en timestamptz not null default now(),
 *     primary key (desde, hasta, empleado_id, campo)
 *   );
 *   alter table public.rrhh_planilla_parametros enable row level security;
 *   revoke all on public.rrhh_planilla_parametros from anon, authenticated;
 *   grant all on public.rrhh_planilla_parametros to service_role;
 *
 * M3 (presentismo, horas normales y motivo): correr `docs/rrhh-planilla-parametros-m3.sql`. Mientras no se corra, la Planilla
 * funciona igual y no deja guardar esos ajustes.
 */

/** Campos que RRHH puede cargar en el encabezado (toda la columna) o ajustar por persona. */
export const CAMPOS_ENCABEZADO = ['totalHs', 'feriadosHs', 'viaticoDias'] as const;
export type CampoEncabezado = (typeof CAMPOS_ENCABEZADO)[number];
/** Todos los campos ajustables por persona: los del encabezado más el presentismo y las horas normales (M3). */
export const CAMPOS_PARAMETRO = [...CAMPOS_ENCABEZADO, 'presentismo', 'normalesHs'] as const;
export type CampoParametro = (typeof CAMPOS_PARAMETRO)[number];

export interface ValorParametro {
  valor: number;
  por: string;
  en: string;
  /** Por qué se ajustó (obligatorio en los ajustes por persona; los del encabezado y los viejos pueden no tenerlo). */
  motivo?: string;
}

export interface ParametrosQuincena {
  /** `false` si falta crear la tabla en Supabase: la Planilla funciona igual, con los valores de Odoo. */
  disponible: boolean;
  /** Valores del encabezado (toda la columna). */
  generales: Partial<Record<CampoEncabezado, ValorParametro>>;
  /** Ajustes por persona: hr.employee.id -> campo -> valor. */
  porEmpleado: Map<number, Partial<Record<CampoParametro, ValorParametro>>>;
}

const TABLA = 'rrhh_planilla_parametros';

/** Lectura tolerante: si la tabla todavía no existe devuelve vacío y avisa, para que la Planilla funcione igual. */
export async function leerParametrosQuincena(desde: string, hasta: string): Promise<ParametrosQuincena> {
  const vacio: ParametrosQuincena = { disponible: false, generales: {}, porEmpleado: new Map() };
  try {
    const admin = getSupabaseAdminClient();
    // Con la columna `motivo`; si todavía no se corrió el SQL de M3, se lee sin ella.
    let { data, error } = await admin.from(TABLA).select('empleado_id, campo, valor, cargado_por, cargado_en, motivo').eq('desde', desde).eq('hasta', hasta);
    if (error) {
      const sinMotivo = await admin.from(TABLA).select('empleado_id, campo, valor, cargado_por, cargado_en').eq('desde', desde).eq('hasta', hasta);
      data = sinMotivo.data?.map((r) => ({ ...r, motivo: null })) ?? null;
      error = sinMotivo.error;
    }
    if (error) throw new Error(error.message);
    const out: ParametrosQuincena = { disponible: true, generales: {}, porEmpleado: new Map() };
    for (const r of data ?? []) {
      const campo = r.campo as CampoParametro;
      if (!CAMPOS_PARAMETRO.includes(campo)) continue;
      const v: ValorParametro = { valor: Number(r.valor), por: r.cargado_por as string, en: r.cargado_en as string, ...(r.motivo ? { motivo: r.motivo as string } : {}) };
      const id = Number(r.empleado_id);
      if (id === 0) {
        if ((CAMPOS_ENCABEZADO as readonly string[]).includes(campo)) out.generales[campo as CampoEncabezado] = v;
      } else out.porEmpleado.set(id, { ...(out.porEmpleado.get(id) ?? {}), [campo]: v });
    }
    return out;
  } catch (err) {
    console.warn('[rrhh-planilla-parametros] no se pudieron leer, la Planilla usa los valores de Odoo:', err instanceof Error ? err.message : err);
    return vacio;
  }
}

/** Guarda un valor (encabezado si empleadoId = 0) o lo borra si `valor` es null (vuelve al valor de Odoo / del encabezado). */
export async function guardarParametro(p: { desde: string; hasta: string; empleadoId: number; campo: CampoParametro; valor: number | null; motivo?: string; usuario: string }): Promise<void> {
  const admin = getSupabaseAdminClient();
  if (p.valor === null) {
    const { error } = await admin.from(TABLA).delete().eq('desde', p.desde).eq('hasta', p.hasta).eq('empleado_id', p.empleadoId).eq('campo', p.campo);
    if (error) throw new Error(error.message);
    return;
  }
  const fila = { desde: p.desde, hasta: p.hasta, empleado_id: p.empleadoId, campo: p.campo, valor: p.valor, cargado_por: p.usuario, cargado_en: new Date().toISOString() };
  const { error } = await admin.from(TABLA).upsert({ ...fila, motivo: p.motivo ?? null }, { onConflict: 'desde,hasta,empleado_id,campo' });
  if (!error) return;
  // Sin la columna `motivo` (falta el SQL de M3): solo se puede guardar lo del encabezado, que no lleva motivo. Un ajuste por persona sin motivo no se guarda.
  if (p.motivo === undefined) {
    const { error: error2 } = await admin.from(TABLA).upsert(fila, { onConflict: 'desde,hasta,empleado_id,campo' });
    if (!error2) return;
    throw new Error(error2.message);
  }
  throw new Error(error.message);
}
