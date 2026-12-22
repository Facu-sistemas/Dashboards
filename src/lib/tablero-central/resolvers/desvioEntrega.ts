import { getCumplimientoData } from '@/lib/odoo/cumplimiento-despachos';
import { getDemoraMes } from '@/lib/odoo/logistica-demora-remito';
import { analizarDemora } from '@/lib/demora-analisis';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Desvío en el plazo de entrega (días), aproximado con Logística > Cumplimiento de entrega: demora promedio de TODOS los despachos
 * del mes contra su fecha programada (los que salieron a tiempo cuentan 0). No es "pedido → producto terminado vs plazo
 * comprometido" del V3 porque ese plazo no se carga en Odoo (commitment_date vacío). Esa pestaña cubre los últimos 6 meses.
 */
export const desvioEntrega: Resolver = async ({ mes }) => {
  const data = await getCumplimientoData();
  const m = data.meses.find((x) => x.month === mes);
  if (!m) return { valor: null, detalle: 'Logística > Cumplimiento de entrega solo cubre los últimos 6 meses' };
  if (!m.total) return { valor: null, detalle: 'No hubo despachos en el mes' };
  const tarde = m.total - m.aTiempo;
  const valor = ((m.demoraPromedioTardios ?? 0) * tarde) / m.total;
  // Dispersión real entre entregas rápidas y lentas (producción → remito, LOG-05): no cambia el valor principal, se muestra al lado.
  const disp = await getDemoraMes(mes)
    .then((d) => analizarDemora(d.productos.flatMap((p) => p.lineas)))
    .catch(() => null);
  const dispersion =
    disp && disp.todas.desvio !== null && disp.p10 !== null && disp.p90 !== null
      ? ` Dispersión entre entregas rápidas y lentas (producción → remito, mismas unidades de Logística > Cumplimiento de entrega): desvío estándar ${fmtNum(disp.todas.desvio, 1)} días; el 80 % central salió entre ${fmtNum(disp.p10)} y ${fmtNum(disp.p90)} días (percentil 10 a 90).`
      : '';
  return {
    valor,
    ...(disp && disp.todas.desvio !== null && disp.p10 !== null && disp.p90 !== null
      ? {
          secundario: {
            etiqueta: 'Dispersión (P10–P90)',
            texto: `${fmtNum(disp.p10)} a ${fmtNum(disp.p90)} días · desvío ${fmtNum(disp.todas.desvio, 1)}`,
            ayuda: 'Cuánto se separan las entregas rápidas de las lentas: demora de producción a remito por unidad despachada en el mes (LOG-05). P10–P90 = el 80 % central de las unidades; desvío = desvío estándar ponderado por unidades. Es una medida de dispersión, distinta del número principal.',
          },
        }
      : {}),
    detalle: `${fmtNum(tarde)} de ${fmtNum(m.total)} despachos salieron tarde, ${fmtNum(m.demoraPromedioTardios ?? 0, 1)} días en promedio; repartido entre todos da ${fmtNum(valor, 1)} días. Aproximación: se mide contra la fecha programada del remito porque el plazo comprometido no se carga en Odoo.${dispersion}`,
  };
};
