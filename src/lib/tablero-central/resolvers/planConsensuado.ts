import type { Resolver } from './tipos';
import { getProduccionGerencia } from '@/lib/odoo/produccion-gerencia';
import { EQ_COL_PROD } from '@/components/gerencia/equivalencias';
import { objetivoProrrateado } from './calculos-comercial';

const redondear = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(n);

/**
 * Cumplimiento del plan consensuado: la misma cuenta del "Total equivalente" de Gerencia General > Producción. Sillones en UE y
 * colchones pasados a sillones equivalentes (10 colchones = 1 sillón), producción real de órdenes terminadas contra el plan
 * consensuado del tablero Odoo "Reunión de equipo de gestión". En el mes en curso el plan se prorratea por días hábiles
 * transcurridos, igual que en la pestaña.
 */
export const planConsensuado: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const r = await getProduccionGerencia(year);
  if (i + 1 > r.mesesConDatos) return { valor: null, detalle: 'Mes que todavía no empezó' };
  const planSil = r.objetivo.sillones[i] ?? 0;
  const planCol = r.objetivo.colchones[i] ?? 0;
  const planMes = planSil + planCol / EQ_COL_PROD;
  if (planMes <= 0) return { valor: null, detalle: 'No hay plan consensuado cargado para ese mes en el tablero de Gerencia' };
  const dt = r.diasTranscurridos[i] ?? 0;
  const dm = r.diasTotal[i] ?? 0;
  const plan = objetivoProrrateado(planMes, dt, dm);
  if (plan <= 0) return { valor: null, detalle: 'Todavía no pasó ningún día hábil del mes' };
  const sil = r.real.sillonesUE[i] ?? 0;
  const col = r.real.colchonesCant[i] ?? 0;
  const real = sil + col / EQ_COL_PROD;
  const prorr = dt < dm ? ` (plan del mes ${fmt(planMes)}, prorrateado a ${dt} de ${dm} días hábiles)` : '';
  return {
    valor: redondear((real / plan) * 100),
    detalle: `Producido ${fmt(real)} / plan ${fmt(plan)} unidades equivalentes${prorr}: sillones ${fmt(sil)} UE + colchones ${fmt(col)} un. ÷ ${EQ_COL_PROD}`,
  };
};
