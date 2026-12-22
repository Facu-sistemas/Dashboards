import { getProductividadPuestos } from '@/lib/productividad-puestos';
import { calcularPorMes } from '@/lib/productividad-calculo';
import { leerHorasHistoricas } from '@/lib/supabase/productividad-horas-historicas';
import { getObjetivoProductividadSeguro } from '@/lib/odoo/objetivos-productividad';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Productividad de mano de obra (%): horas de producción (tiempo estándar de las órdenes terminadas) ÷ horas fichadas en
 * Producción, vista Planta, días terminados del mes. Es exactamente el número principal de Producción > Productividad.
 * Las fichadas por puesto en Odoo existen desde noviembre 2026; enero a octubre salen de las horas del reloj anterior
 * cargadas a mano (aproximadas), igual que en esa pestaña.
 */
export const productividadMo: Resolver = async ({ mes }) => {
  const [data, historicas, objetivoOdoo] = await Promise.all([getProductividadPuestos(mes), leerHorasHistoricas(), getObjetivoProductividadSeguro(mes)]);
  // El objetivo sale del tablero de Odoo (hoja del año, "OBJETIVO DE PRODUCTIVIDAD"); sin dato usa el fijo del catálogo.
  const objetivo = objetivoOdoo ?? undefined;
  const [fila] = calcularPorMes([data], 'planta', mes, mes, {}, historicas.filas);
  if (!fila || fila.fich <= 0 || fila.pct === null) return { valor: null, objetivo, detalle: 'Sin horas fichadas de Producción en ese mes (las fichadas por puesto en Odoo existen desde noviembre 2026; antes se cargan a mano en Producción > Productividad)' };
  return {
    valor: Math.round(fila.pct * 10) / 10,
    objetivo,
    detalle: `${fmtNum(fila.prod)} hs de producción ÷ ${fmtNum(fila.fich)} hs fichadas${fila.historico ? ' (horas aproximadas del reloj anterior, cargadas a mano: pueden estar 2-4% arriba)' : ` (${fila.personas} personas, días terminados del mes)`}`,
  };
};
