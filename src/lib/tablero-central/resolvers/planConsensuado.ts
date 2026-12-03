import type { Resolver } from './tipos';
import { getProduccionGerencia } from '@/lib/odoo/produccion-gerencia';

const redondear = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(n);

/**
 * Producción real del mes (órdenes terminadas) vs el plan consensuado de Gerencia (tablero Odoo "Reunión de equipo de
 * gestión"). Sillones en unidades equivalentes, colchones en unidades (así está cargado el consensuado); general = suma.
 */
export const planConsensuado: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const r = await getProduccionGerencia(year);
  if (i + 1 > r.mesesConDatos) return { valor: null, detalle: 'Mes que todavía no empezó' };
  const plan = (r.objetivo.sillones[i] ?? 0) + (r.objetivo.colchones[i] ?? 0);
  if (plan <= 0) return { valor: null, detalle: 'No hay plan consensuado cargado para ese mes en el tablero de Gerencia' };
  const sil = r.real.sillonesUE[i] ?? 0;
  const col = r.real.colchonesCant[i] ?? 0;
  return {
    valor: redondear(((sil + col) / plan) * 100),
    detalle: `Producido ${fmt(sil + col)} / plan ${fmt(plan)} (sillones ${fmt(sil)}/${fmt(r.objetivo.sillones[i] ?? 0)} UE, colchones ${fmt(col)}/${fmt(r.objetivo.colchones[i] ?? 0)} un.)`,
  };
};
