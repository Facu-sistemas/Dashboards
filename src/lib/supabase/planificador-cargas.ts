import { getSupabaseAdminClient } from './admin';
import type { PlanificadorData } from '@/lib/odoo/logistica-planificador';
import { economia, planificar, type Escenario } from '@/lib/planificador-cargas';

/** Fotos del Planificador de cargas (tabla `planificador_cargas_fotos`, ver docs/planificador-cargas-fotos.sql). Solo servidor. */

const TABLA = 'planificador_cargas_fotos';
export const PARAMETROS_BASE = { objetivo: 90, maximo: 96, camionesDia: 4 };

export interface EstadoHistorial {
  disponible: boolean;
  fotos: number;
  ultima: string | null;
}

export async function estadoHistorial(): Promise<EstadoHistorial> {
  try {
    const { data, count, error } = await getSupabaseAdminClient().from(TABLA).select('creado_en', { count: 'exact' }).order('creado_en', { ascending: false }).limit(1);
    if (error) return { disponible: false, fotos: 0, ultima: null };
    return { disponible: true, fotos: count ?? 0, ultima: (data?.[0]?.creado_en as string | undefined) ?? null };
  } catch {
    return { disponible: false, fotos: 0, ultima: null };
  }
}

/** Guarda el corte con precios, stock, OP y los dos escenarios. Si ya hay foto de ese momento no la pisa. */
export async function guardarFoto(d: PlanificadorData, momento: 'inicio' | 'cierre'): Promise<boolean> {
  const cupos = d.dias.map((_, i) => (i === 0 && !d.hoyHabil ? 0 : Math.max(0, PARAMETROS_BASE.camionesDia - (i === 0 ? d.cargasHoy : 0))));
  const escenario = (e: Escenario) =>
    planificar(d, { escenario: e, objetivo: PARAMETROS_BASE.objetivo, maximo: PARAMETROS_BASE.maximo, cupos, usarOp: true }).camiones.map((c) => ({
      id: c.id, dia: c.dia, zona: c.zona, m3: c.m3, economia: economia(c.items, d.tarifaIdeal),
      items: c.items.map((i) => ({ linea: i.linea.id, cantidad: i.cantidad, yaFacturadas: i.yaFacturadas, partes: i.partes })),
    }));
  const datos = { version: 1, generado: d.generado, parametros: { ...PARAMETROS_BASE, cupos }, dias: d.dias, tarifaIdeal: d.tarifaIdeal, lineas: d.lineas, stock: d.stock, ops: d.ops, fifo: escenario('fifo'), consolidado: escenario('consolidado') };
  const { data, error } = await getSupabaseAdminClient().from(TABLA).upsert({ fecha: d.hoy, momento, datos }, { onConflict: 'fecha,momento', ignoreDuplicates: true }).select('fecha');
  if (error) throw new Error(`No se pudo guardar la foto del planificador: ${error.message}`);
  return (data?.length ?? 0) > 0;
}
