import { getCargaRealMes } from '@/lib/odoo/logistica-carga-real';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Eficiencia de carga de camiones (%), la misma de Logística > Avance de carga y del Power BI de logística: m³ despachados en
 * los camiones del mes ÷ la capacidad máxima de esos camiones. Las cargas (qué remito va en qué camión) salen de la planilla
 * "REGISTRO DE CARGAS" y los m³ de Odoo; ver logistica-carga-real.ts.
 */
export const cargaM3: Resolver = async ({ mes }) => {
  const r = await getCargaRealMes(mes);
  if (r.futuro) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  if (r.pct === null) return { valor: null, detalle: 'Todavía no hay camiones con capacidad cargada en la planilla de cargas para el mes' };
  const aviso = r.sinCapacidad.length ? ` · Sin capacidad en la planilla: ${r.sinCapacidad.join(', ')}` : '';
  return {
    valor: r.pct,
    detalle: `${fmtNum(r.m3)} m³ cargados ÷ ${fmtNum(r.capacidad)} m³ de capacidad de ${r.camiones} camiones${aviso}`,
  };
};
