import { getProductividadHoras, GRUPOS } from '@/lib/productividad-horas';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

const DIAS_REFERENCIA = 180;

/**
 * Productividad de mano de obra (%): unidades equivalentes por hora-hombre del mes (Planta > Productividad: Odoo +
 * fichador facial, vista Planta, solo días completos) contra el rendimiento promedio de los últimos 180 días (= 100%).
 * Aproximación: no hay un estándar de minutos teóricos por unidad cargado en la web.
 */
export const productividadMo: Resolver = async ({ mes }) => {
  const r = await getProductividadHoras(DIAS_REFERENCIA);
  const tot = (dias: typeof r.dias) => {
    let ueq = 0;
    let horas = 0;
    let n = 0;
    for (const d of dias) {
      if (d.enCurso) continue;
      const g = d.grupos;
      const h = GRUPOS.reduce((s, k) => s + g[k].horas, 0);
      const inc = GRUPOS.reduce((s, k) => s + g[k].incompletas, 0);
      const pers = GRUPOS.reduce((s, k) => s + g[k].personas, 0);
      const u = g.living.ueq + g.colchones.ueq;
      if (inc > 0.25 * (pers + inc) || h <= 0 || u <= 0) continue;
      ueq += u;
      horas += h;
      n++;
    }
    return { ueq, horas, n };
  };
  const base = tot(r.dias);
  const m = tot(r.dias.filter((d) => d.dia.startsWith(mes)));
  if (!m.n || !base.horas) return { valor: null, detalle: 'Sin días completos de producción y fichadas en ese mes (se consulta hasta 180 días atrás)' };
  const pm = m.ueq / m.horas;
  const pb = base.ueq / base.horas;
  return {
    valor: Math.round((pm / pb) * 1000) / 10,
    detalle: `${fmtNum(pm, 2)} UE por hora-hombre del mes (${fmtNum(m.ueq)} UE / ${fmtNum(m.horas)} hs, ${m.n} días) vs ${fmtNum(pb, 2)} promedio de los últimos 180 días`,
  };
};
