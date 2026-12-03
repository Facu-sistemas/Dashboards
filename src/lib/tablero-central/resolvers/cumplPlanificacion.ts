import type { Resolver } from './tipos';
import { getPlanProduccion } from '@/lib/odoo/plan-produccion';

const redondear = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(n);

/**
 * Cumplimiento de la planificación del mes: lo planificado para un día Y cerrado ese mismo día, sobre lo planificado
 * hasta hoy (misma definición confirmada para Planta > Plan de producción). Colchones en unidades, Living en
 * unidades equivalentes; el general suma ambos grupos. Solo lectura de Odoo.
 */
export const cumplPlanificacion: Resolver = async ({ mes }) => {
  const plan = await getPlanProduccion('month', `${mes}-01`);
  const { colchones: c, living: l } = plan;
  const planificado = c.planificadoAHoy + l.planificadoAHoy;
  if (planificado <= 0) return { valor: null, detalle: 'No hay producción planificada hasta hoy en ese mes' };
  const cumplido = c.producido + l.producido;
  const valor = redondear((cumplido / planificado) * 100);
  return {
    valor,
    detalle: `Cumplido en el día planificado ${fmt(cumplido)} / planificado a hoy ${fmt(planificado)} (colchones ${fmt(c.producido)}/${fmt(c.planificadoAHoy)} un., living ${fmt(l.producido)}/${fmt(l.planificadoAHoy)} UE)`,
  };
};
