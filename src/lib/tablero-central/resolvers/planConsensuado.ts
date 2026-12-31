import type { Resolver } from './tipos';
import { getProduccionGerencia } from '@/lib/odoo/produccion-gerencia';
import { objetivoProrrateado } from './calculos-comercial';

const redondear = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(n);

/**
 * Cumplimiento del plan consensuado: la misma cuenta del "Total equivalente" de Gerencia General > Producción. El plan es la fila
 * «Consensuado equivalente Unidades» del tablero Odoo "Reunión de equipo de gestión". En el mes en curso se prorratea por días
 * hábiles transcurridos, igual que en la pestaña.
 */
export const planConsensuado: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const r = await getProduccionGerencia(year);
  if (i + 1 > r.mesesConDatos) return { valor: null, detalle: 'Mes que todavía no empezó' };
  const planMes = r.equivalente.objetivo[i] ?? 0;
  if (planMes <= 0) return { valor: null, detalle: 'No hay plan consensuado cargado para ese mes en el tablero de Gerencia' };
  const dt = r.diasTranscurridos[i] ?? 0;
  const dm = r.diasTotal[i] ?? 0;
  const plan = objetivoProrrateado(planMes, dt, dm);
  if (plan <= 0) return { valor: null, detalle: 'Todavía no pasó ningún día hábil del mes' };
  const sil = r.real.sillonesUE[i] ?? 0;
  const col = r.real.colchonesCant[i] ?? 0;
  const real = r.equivalente.real[i] ?? 0;
  const prorr = dt < dm ? ` (plan del mes ${fmt(planMes)}, prorrateado a ${dt} de ${dm} días hábiles)` : '';
  return {
    valor: redondear((real / plan) * 100),
    detalle: `Producido ${fmt(real)} / plan ${fmt(plan)} unidades equivalentes${prorr}: sillones ${fmt(sil)} UE + colchones ${fmt(col)} un.`,
  };
};
