import { getDemoraDespachoMes } from '@/lib/odoo/logistica-demora-despacho';
import { estadisticas, META_GENERAL_DIAS, ETIQUETA_MOTIVO, type MotivoNoCalculable } from '@/lib/demora-logistica';
import { resumirRegistros } from '@/lib/demora-logistica-vista';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * LOG 05 · Demora logística de despacho (días): promedio ponderado por unidades físicas de los días entre el inicio (la mayor entre la
 * confirmación del pedido y la disponibilidad de la unidad en el depósito apto) y su despacho a cliente, de lo despachado en el mes.
 * Es el mismo número de Logística > Cumplimiento de entrega (sin filtros).
 */
export const demoraLogisticaDespacho: Resolver = async ({ mes }) => {
  const d = await getDemoraDespachoMes(mes);
  const { grupo } = resumirRegistros(d.registros);
  const e = estadisticas(grupo);
  if (e.promedio === null || e.desvio === null) return { valor: null, detalle: 'Ninguna unidad despachada del mes tiene inicio calculable (o el mes todavía no empezó)' };
  const nc = Object.entries(grupo.noCalculables) as [MotivoNoCalculable, number][];
  const motivos = nc.length ? ` Sin inicio calculable: ${nc.map(([m, c]) => `${fmtNum(c)} (${ETIQUETA_MOTIVO[m].replace(/\.$/, '').toLowerCase()})`).join('; ')}. No se completan con cero.` : '';
  return {
    valor: e.promedio,
    secundario: {
      etiqueta: 'Calculables',
      texto: `${fmtNum(e.calculables)} unidades`,
      ayuda: `Unidades despachadas en el mes con inicio identificable (${fmtNum(e.cobertura ?? 0, 1)} % de las ${fmtNum(e.despachadas)} despachadas). Desvío estándar ${fmtNum(e.desvio, 2)} días. Meta provisoria ${fmtNum(META_GENERAL_DIAS, 2)} días.`,
    },
    detalle: `${fmtNum(e.promedio, 2)} días de promedio ponderado por unidades desde que la unidad tuvo stock apto y demanda confirmada hasta su despacho: ${fmtNum(e.calculables)} de ${fmtNum(e.despachadas)} unidades despachadas calculables (${fmtNum(e.cobertura ?? 0, 1)} %), desvío ${fmtNum(e.desvio, 2)} días, máximo ${e.maximo} días.${motivos} Piloto: pendiente conciliar con Inventario a fecha de Odoo.`,
  };
};
