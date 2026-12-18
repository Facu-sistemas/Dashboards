import { getAjustesInventario } from '@/lib/odoo/ajustes-inventario';
import { CATEGORIAS_PRODUCTO_FINAL_AJUSTES } from '@/lib/odoo/ajustes-inventario-defaults';
import { fmtPesos } from './calculos-comercial';
import type { Resolver } from './tipos';

/** Objetivo en $ si el mes no tiene uno cargado en la hoja «Objetivos Inventario» (el mismo del catálogo). */
const OBJETIVO_POR_DEFECTO = 600_000;

/**
 * Diferencias de inventario de producto final: lo mismo que muestra Planta > Ajustes de inventario en la vista «Producto terminado»
 * (las 10 categorías de producto final). Valor = $ neto ajustado del mes (ingresos + egresos de los ajustes) sin signo, porque lo que
 * importa es cuánto se desvió, no para qué lado; el signo queda en el detalle. Objetivo = fila «Producto Terminado» de la hoja
 * «Objetivos Inventario» del mes (en $); la tarjeta muestra abajo el % de cumplimiento = objetivo ÷ diferencia real, tope 100%, como la pestaña.
 */
export const difInventarioPf: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const ajustes = await getAjustesInventario(year, { categorias: CATEGORIAS_PRODUCTO_FINAL_AJUSTES });
  const neto = ajustes.mensual[i]?.netoValor ?? 0;
  const objetivo = ajustes.base.objetivoProductoTerminado[i] ?? OBJETIVO_POR_DEFECTO;
  const desvio = Math.abs(neto);
  const cumplimiento = desvio <= objetivo ? 100 : Math.floor((objetivo / desvio) * 100);
  return {
    valor: Math.round(desvio),
    objetivo,
    secundario: {
      etiqueta: '% del objetivo',
      texto: `${cumplimiento}%`,
      ayuda: 'Cumplimiento = objetivo ÷ diferencia real, tope 100% (el mismo de Planta > Ajustes de inventario, vista Producto terminado). 100% = la diferencia no pasó el objetivo del mes.',
    },
    detalle: `${neto < 0 ? 'Ajuste a la baja' : 'Ajuste al alza'}: $ neto ajustado ${fmtPesos(neto)} (10 categorías de producto final) contra un objetivo de ${fmtPesos(objetivo)}${ajustes.base.objetivoProductoTerminado[i] == null ? ' (fijo: el mes no tiene objetivo cargado en la hoja)' : ' (hoja «Objetivos Inventario»)'}`,
  };
};
