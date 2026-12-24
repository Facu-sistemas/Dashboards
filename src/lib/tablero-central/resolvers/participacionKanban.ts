import { getComposicionStock } from '@/lib/odoo/logistica-composicion-stock';
import { OBJETIVO_PARTICIPACION_KANBAN, participacionKanban as calcular } from '@/lib/kanban-participacion';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * LOG 06 · Participación Kanban en stock físico (%): unidades físicas de colchones Kanban ÷ unidades físicas de toda la macro Colchones
 * (espuma, EPS, resortes y bases) al fin del mes, o a hoy en el mes en curso. Solo unidades, sin dinero ni volumen equivalente.
 */
export const participacionKanban: Resolver = async ({ mes }) => {
  const hoy = getArgentinaTodayIso();
  if (mes > hoy.slice(0, 7)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const corte = mes === hoy.slice(0, 7) ? hoy : new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const d = await getComposicionStock(corte);
  const r = calcular(d.productos);
  if (r.pct === null) return { valor: null, detalle: 'Sin stock físico de Colchones al corte' };
  const fecha = corte.split('-').reverse().join('/');
  return {
    valor: r.pct,
    secundario: { etiqueta: 'Kanban / Colchones', texto: `${fmtNum(r.kanban)} / ${fmtNum(r.total)} un.`, ayuda: `Unidades físicas Kanban sobre el total de la macro Colchones (incluye bases) al ${fecha}. No Kanban: ${fmtNum(r.noKanban)} un. (${fmtNum(r.pctNoKanban ?? 0, 1)} %).` },
    detalle: `${fmtNum(r.pct, 1)} % = ${fmtNum(r.kanban)} unidades Kanban / ${fmtNum(r.total)} unidades físicas de Colchones (espuma, EPS, resortes y bases) al ${fecha}. Objetivo inicial ≥ ${OBJETIVO_PARTICIPACION_KANBAN} %, configurable. Resultado compartido con Planificación y Producción, no solo de Logística. Política: Kanban = colchón sin la ruta MTO en Odoo (clasificación de hoy, sin historial de política). Piloto: pendiente conciliar con Inventario a fecha.`,
  };
};
