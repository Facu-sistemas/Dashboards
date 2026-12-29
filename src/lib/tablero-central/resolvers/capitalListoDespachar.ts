import { getComposicionStock } from '@/lib/odoo/logistica-composicion-stock';
import { clasificarProducto, participacion, reventaHasta90, sumarClasificaciones, totalValorizado } from '@/lib/composicion-stock';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { fmtNum, fmtPesos } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * LOG 04 · Capital listo para despachar ($M): valor a costo del stock No Kanban con pedido (unidades físicas asignadas a demanda confirmada
 * pendiente, hasta el menor entre stock y demanda de cada variante) al fin del mes, o a hoy en el mes en curso. Es costo de inventario, no
 * facturación ni margen. Es un techo: los bloqueos comerciales o de calidad no se pueden verificar. La composición completa (Kanban, con y
 * sin pedido) está en Logística > Composición del stock.
 */
export const capitalListoDespachar: Resolver = async ({ mes }) => {
  const hoy = getArgentinaTodayIso();
  if (mes > hoy.slice(0, 7)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const corte = mes === hoy.slice(0, 7) ? hoy : new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const d = await getComposicionStock(corte);
  const t = sumarClasificaciones(d.productos.map((p) => clasificarProducto({ ...p, maximo: null })));
  const total = totalValorizado(t);
  if (total.v <= 0) return { valor: null, detalle: 'No hay stock valorizado de producto terminado al corte' };
  const fecha = corte.split('-').reverse().join('/');
  return {
    valor: t.conPedido.v / 1_000_000,
    secundario: {
      etiqueta: 'Sobre el stock total',
      texto: `${fmtNum(participacion(t.conPedido.v, total.v) ?? 0, 1)} %`,
      ayuda: `Parte del stock valorizado del corte (${fmtPesos(total.v)}) que es No Kanban con pedido. Kanban ${fmtNum(participacion(t.kanban.v, total.v) ?? 0, 1)} %, Reventa con cobertura hasta 90 días ${fmtNum(participacion(reventaHasta90(t).v, total.v) ?? 0, 1)} % y No Kanban sin pedido ${fmtNum(participacion(t.sinPedido.v, total.v) ?? 0, 1)} %.`,
    },
    detalle:
      `${fmtPesos(t.conPedido.v)} a costo en ${fmtNum(t.conPedido.u)} unidades No Kanban con pedido, ${fmtNum(participacion(t.conPedido.v, total.v) ?? 0, 1)} % del stock valorizado (${fmtPesos(total.v)}), al ${fecha}. ` +
      `Espera: verde 0-4 días ${fmtPesos(t.espera.verde.v)}, amarillo 5-10 ${fmtPesos(t.espera.amarillo.v)}, rojo más de 10 ${fmtPesos(t.espera.rojo.v)}` +
      `${t.esperaSinInicio.u > 0 ? `, sin fecha de inicio ${fmtPesos(t.esperaSinInicio.v)}` : ''}. Valor a costo, no facturación ni margen; techo potencialmente despachable (bloqueos sin verificar). ` +
      `${t.sinValorar > 0 ? `${fmtNum(t.sinValorar)} unidades sin costo confiable quedan afuera. ` : ''}Objetivo económico a definir con Gastón. Piloto: pendiente conciliar con Inventario a fecha de Odoo.`,
  };
};
