// Política de inventario del plan de compras MP (editable por Compras/dev) y registro de los cambios mandados a Odoo.
// Tablas: docs/plan-compras-politica.sql. Si no existen, se usa la política de la planilla y no se puede editar.
import { getSupabaseAdminClient } from './admin';
import { ABASTECIMIENTOS, POLITICA, type ExcepcionInsumo, type ParametrosPolitica } from '@/lib/plan-compras-mp-tipos';

export interface PoliticaGuardada {
  tablaDisponible: boolean;
  parametros: ParametrosPolitica;
  editada: boolean;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
  excepciones: ExcepcionInsumo[];
}

const numOr = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const numONull = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** Completa lo que falte con la política de la planilla (por si se agrega un parámetro nuevo después de guardar). */
export function normalizarParametros(raw: unknown): ParametrosPolitica {
  const r = (raw ?? {}) as Partial<ParametrosPolitica>;
  const lt = {} as ParametrosPolitica['leadTimeDias'];
  const seg = {} as ParametrosPolitica['seguridadSemanas'];
  for (const a of ABASTECIMIENTOS) {
    lt[a] = numOr(r.leadTimeDias?.[a], POLITICA.leadTimeDias[a]);
    seg[a] = {
      A: numOr(r.seguridadSemanas?.[a]?.A, POLITICA.seguridadSemanas[a].A),
      B: numOr(r.seguridadSemanas?.[a]?.B, POLITICA.seguridadSemanas[a].B),
      C: numOr(r.seguridadSemanas?.[a]?.C, POLITICA.seguridadSemanas[a].C),
    };
  }
  return {
    leadTimeDias: lt,
    seguridadSemanas: seg,
    claseAHasta: numOr(r.claseAHasta, POLITICA.claseAHasta),
    claseBHasta: numOr(r.claseBHasta, POLITICA.claseBHasta),
    mesesHistoria: numOr(r.mesesHistoria, POLITICA.mesesHistoria),
    leadTimeDesdeOdoo: typeof r.leadTimeDesdeOdoo === 'boolean' ? r.leadTimeDesdeOdoo : POLITICA.leadTimeDesdeOdoo,
    pocketPorMes: numOr(r.pocketPorMes, POLITICA.pocketPorMes),
    epsPorSemana: numOr(r.epsPorSemana, POLITICA.epsPorSemana),
    pctSommier: numOr(r.pctSommier, POLITICA.pctSommier),
    metrosTelaPorSillon: numOr(r.metrosTelaPorSillon, POLITICA.metrosTelaPorSillon),
  };
}

type FilaExc = {
  product_id: number; nombre: string; lead_time_dias: number | null; seguridad_semanas: number | null; clase_fija: string | null; multiplo: number | null;
  minimo_compra: number | null; coeficiente: number | null; min_fijo: number | null; max_fijo: number | null; no_exportar: boolean; motivo: string;
  actualizado_por: string | null; updated_at: string | null;
};

const aExcepcion = (r: FilaExc): ExcepcionInsumo => ({
  productId: Number(r.product_id),
  nombre: r.nombre,
  leadTimeDias: numONull(r.lead_time_dias),
  seguridadSemanas: numONull(r.seguridad_semanas),
  claseFija: r.clase_fija === 'A' || r.clase_fija === 'B' || r.clase_fija === 'C' ? r.clase_fija : null,
  multiplo: numONull(r.multiplo),
  minimoCompra: numONull(r.minimo_compra),
  coeficiente: numONull(r.coeficiente),
  minFijo: numONull(r.min_fijo),
  maxFijo: numONull(r.max_fijo),
  noExportar: !!r.no_exportar,
  motivo: r.motivo,
  actualizadoPor: r.actualizado_por,
  actualizadoEn: r.updated_at,
});

export async function leerPolitica(): Promise<PoliticaGuardada> {
  const db = getSupabaseAdminClient();
  const [p, e] = await Promise.all([
    db.from('plan_compras_parametros').select('datos, actualizado_por, updated_at').eq('id', 1).maybeSingle(),
    db.from('plan_compras_excepciones').select('*').order('nombre').limit(2000),
  ]);
  if (p.error || e.error) {
    console.error('[plan-compras-politica]', p.error?.message ?? e.error?.message);
    return { tablaDisponible: false, parametros: POLITICA, editada: false, actualizadoPor: null, actualizadoEn: null, excepciones: [] };
  }
  return {
    tablaDisponible: true,
    parametros: p.data ? normalizarParametros(p.data.datos) : POLITICA,
    editada: !!p.data,
    actualizadoPor: p.data?.actualizado_por ?? null,
    actualizadoEn: p.data?.updated_at ?? null,
    excepciones: ((e.data ?? []) as FilaExc[]).map(aExcepcion),
  };
}

export async function guardarParametros(datos: ParametrosPolitica, usuario: string): Promise<void> {
  const { error } = await getSupabaseAdminClient()
    .from('plan_compras_parametros')
    .upsert({ id: 1, datos, actualizado_por: usuario, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

export async function guardarExcepcion(x: Omit<ExcepcionInsumo, 'actualizadoPor' | 'actualizadoEn'>, usuario: string): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('plan_compras_excepciones').upsert(
    {
      product_id: x.productId,
      nombre: x.nombre,
      lead_time_dias: x.leadTimeDias,
      seguridad_semanas: x.seguridadSemanas,
      clase_fija: x.claseFija,
      multiplo: x.multiplo,
      minimo_compra: x.minimoCompra,
      coeficiente: x.coeficiente,
      min_fijo: x.minFijo,
      max_fijo: x.maxFijo,
      no_exportar: x.noExportar,
      motivo: x.motivo,
      actualizado_por: usuario,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'product_id' },
  );
  if (error) throw new Error(error.message);
}

export async function borrarExcepcion(productId: number): Promise<void> {
  const { error } = await getSupabaseAdminClient().from('plan_compras_excepciones').delete().eq('product_id', productId);
  if (error) throw new Error(error.message);
}

// ---------- Registro de cambios en Odoo ----------

export interface ValoresRegla {
  min: number;
  max: number;
  multiplo: number;
}

export interface FilaLog {
  id: number;
  lote: string;
  orderpointId: number;
  productId: number;
  nombre: string;
  antes: ValoresRegla;
  despues: ValoresRegla;
  usuario: string;
  creadoEn: string;
  deshechoEn: string | null;
  deshechoPor: string | null;
}

type FilaLogDb = {
  id: number; lote: string; orderpoint_id: number; product_id: number; nombre: string; antes: ValoresRegla; despues: ValoresRegla; usuario: string;
  created_at: string; deshecho_en: string | null; deshecho_por: string | null;
};
const aLog = (r: FilaLogDb): FilaLog => ({
  id: Number(r.id), lote: r.lote, orderpointId: r.orderpoint_id, productId: r.product_id, nombre: r.nombre, antes: r.antes, despues: r.despues,
  usuario: r.usuario, creadoEn: r.created_at, deshechoEn: r.deshecho_en, deshechoPor: r.deshecho_por,
});

export async function registrarCambios(filas: Omit<FilaLog, 'id' | 'creadoEn' | 'deshechoEn' | 'deshechoPor'>[]): Promise<void> {
  if (!filas.length) return;
  const { error } = await getSupabaseAdminClient().from('plan_compras_odoo_log').insert(
    filas.map((f) => ({ lote: f.lote, orderpoint_id: f.orderpointId, product_id: f.productId, nombre: f.nombre, antes: f.antes, despues: f.despues, usuario: f.usuario })),
  );
  if (error) throw new Error(error.message);
}

/** Últimos cambios (para la lista de envíos y el botón Deshacer). */
export async function leerCambios(limite = 400): Promise<{ disponible: boolean; filas: FilaLog[] }> {
  const { data, error } = await getSupabaseAdminClient().from('plan_compras_odoo_log').select('*').order('created_at', { ascending: false }).limit(limite);
  if (error) {
    console.error('[plan-compras-odoo-log]', error.message);
    return { disponible: false, filas: [] };
  }
  return { disponible: true, filas: ((data ?? []) as FilaLogDb[]).map(aLog) };
}

export async function leerLote(lote: string): Promise<FilaLog[]> {
  const { data, error } = await getSupabaseAdminClient().from('plan_compras_odoo_log').select('*').eq('lote', lote);
  if (error) throw new Error(error.message);
  return ((data ?? []) as FilaLogDb[]).map(aLog);
}

export async function marcarDeshecho(ids: number[], usuario: string): Promise<void> {
  if (!ids.length) return;
  const { error } = await getSupabaseAdminClient().from('plan_compras_odoo_log').update({ deshecho_en: new Date().toISOString(), deshecho_por: usuario }).in('id', ids);
  if (error) throw new Error(error.message);
}
