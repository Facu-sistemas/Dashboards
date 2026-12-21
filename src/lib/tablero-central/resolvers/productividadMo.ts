import { getProductividadPuestos } from '@/lib/productividad-puestos';
import { calcularProductividad } from '@/lib/productividad-calculo';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Productividad de mano de obra (%): horas de producción (tiempo estándar de las órdenes terminadas) ÷ horas fichadas en
 * Producción, vista Planta, días terminados del mes. Es exactamente el número principal de Producción > Productividad.
 * Las fichadas por puesto en Odoo existen desde noviembre 2026: antes de eso no hay dato.
 */
export const productividadMo: Resolver = async ({ mes }) => {
  const data = await getProductividadPuestos(mes);
  const r = calcularProductividad(data, 'planta');
  if (r.fich <= 0) return { valor: null, detalle: 'Sin horas fichadas de Producción en ese mes (las fichadas por puesto en Odoo existen desde noviembre 2026)' };
  return {
    valor: Math.round(r.pct! * 10) / 10,
    detalle: `${fmtNum(r.prod)} hs de producción ÷ ${fmtNum(r.fich)} hs fichadas (${r.personas} personas, días terminados del mes)`,
  };
};
