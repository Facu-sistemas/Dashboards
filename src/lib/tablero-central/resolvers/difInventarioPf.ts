import { getAjustesInventario } from '@/lib/odoo/ajustes-inventario';
import { CATEGORIAS_PRODUCTO_FINAL_AJUSTES } from '@/lib/odoo/ajustes-inventario-defaults';
import { fmtPesos, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

const pesosM = (n: number) => `${n < 0 ? '-' : ''}$${(Math.abs(n) / 1_000_000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;

/**
 * Diferencias de inventario de producto final: lo mismo que muestra Planta > Ajustes de inventario con sus filtros por defecto
 * (las 10 categorías de producto final). Plata = $ neto ajustado del mes (ingresos + egresos de los ajustes de inventario);
 * porcentaje = ese neto sobre la facturación del mes (la tarjeta "Desvío s/ facturación", columna Filtro). El porcentaje se
 * muestra sin signo porque lo que importa es cuánto se desvió, no para qué lado; el signo queda en la plata.
 */
export const difInventarioPf: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const ajustes = await getAjustesInventario(year, { categorias: CATEGORIAS_PRODUCTO_FINAL_AJUSTES });
  const neto = ajustes.mensual[i]?.netoValor ?? 0;
  const facturacion = ajustes.base.facturacion[i] ?? 0;
  const r = razon(neto, facturacion);
  if (r === null) return { valor: null, detalle: 'Todavía no hay facturación del mes para calcular el porcentaje' };
  return {
    valor: Math.abs(r) * 100,
    secundario: {
      etiqueta: '$ neto ajustado',
      texto: pesosM(neto),
      ayuda: 'Ingresos + egresos de los ajustes de inventario del mes, solo producto final (colchones, reventa y sillones). Negativo = se ajustó stock a la baja. Abajo va ese importe sin signo sobre la facturación del mes: es lo que mide el semáforo contra el objetivo.',
    },
    detalle: `${r < 0 ? 'Ajuste a la baja' : 'Ajuste al alza'}: $ neto ajustado ${fmtPesos(neto)} (10 categorías de producto final, como los filtros de Planta > Ajustes de inventario) ÷ facturación del mes ${fmtPesos(facturacion)}`,
  };
};
