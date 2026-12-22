import { getDemoraMes, resumirDemora } from '@/lib/odoo/logistica-demora-remito';
import { analizarDemora, UMBRAL_SIN_CIERRE_DIAS } from '@/lib/demora-analisis';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Demora de producción a remito (días): promedio ponderado por unidades de los días entre el fin de fabricación y el remito de cada unidad
 * despachada en el mes (trazabilidad directa y, si no hay, FIFO por producto). Es el mismo número de Logística > Cumplimiento de entrega (sin filtros).
 */
export const demoraProduccionRemito: Resolver = async ({ mes }) => {
  const d = await getDemoraMes(mes);
  const r = resumirDemora(d.productos);
  if (r.promedio === null || r.desvio === null) return { valor: null, detalle: 'Ninguna unidad despachada del mes se pudo vincular con una orden de producción (o el mes todavía no empezó)' };
  const a = analizarDemora(d.productos.flatMap((p) => p.lineas));
  const dia = (v: number | null) => (v === null ? '—' : fmtNum(v, 1));
  const extra =
    ` Para pedido vs stock: ${fmtNum(a.pedido.unidadesVinculadas)} unidades fabricadas para un pedido de venta (${dia(a.pedido.promedio)} días de promedio) y ${fmtNum(a.stock.unidadesVinculadas)} fabricadas para stock, sin pedido (${dia(a.stock.promedio)} días; el stock debería ser 0).` +
    ` Sin cierre (más de ${UMBRAL_SIN_CIERRE_DIAS} días, posible consignación, remito sin cerrar o stock viejo): ${fmtNum(a.sinCierreUnidades)} unidades (${dia(a.sinCierrePct)} %); sin ellas el promedio sería ${dia(a.sinCierre.promedio)} días (no es el número principal).` +
    ` Dispersión: el 80 % central de las unidades salió entre ${dia(a.p10)} y ${dia(a.p90)} días (percentil 10 a 90).`;
  return {
    valor: r.promedio,
    secundario: {
      etiqueta: 'Desvío estándar',
      texto: `${fmtNum(r.desvio, 1)} días`,
      ayuda: 'Cuánto se dispersan las demoras alrededor del promedio, en días. Cuanto más alto, más impredecible es cuánto tarda cada producto en salir.',
    },
    detalle: `${fmtNum(r.promedio, 1)} días de promedio ponderado por unidades entre el fin de fabricación y el remito: ${fmtNum(r.unidades)} de ${fmtNum(r.despachadas)} unidades despachadas vinculadas (${fmtNum(r.cobertura ?? 0, 1)} %), ${fmtNum(r.dentroObjetivo ?? 0, 1)} % dentro de los 6 días. Las unidades sin trazabilidad (stock inicial o fabricadas antes de la historia leída) no entran.${extra}`,
  };
};
