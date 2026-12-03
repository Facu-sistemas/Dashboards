import { searchReadAll } from '@/lib/odoo/client';
import { monthBounds } from '@/lib/date';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/** "PRESUPUESTO 2026" en estado Validado (el aprobado). Hay otro, "PRESUPUESTO 2026 (P)", en estado Confirmado: no se usa. */
const ESTADO_APROBADO = 'validate';
const CUENTA_RRHH = 'RECURSOS HUMANOS';

interface Linea extends Record<string, unknown> {
  date_from: string;
  planned_amount: number;
  practical_amount: number;
}

/**
 * Utilización del presupuesto de RRHH (%), acumulado del año hasta el mes: gasto real ÷ presupuesto de las líneas de presupuesto de
 * Odoo (crossovered.budget.lines) de la cuenta analítica RECURSOS HUMANOS, del presupuesto aprobado. El mes en curso entra
 * proporcional a los días corridos. Solo lectura.
 */
export const presupuestoRrhh: Resolver = async ({ mes }) => {
  const anio = mes.slice(0, 4);
  const { endExclusive } = monthBounds(mes);
  const lineas = await searchReadAll<Linea>({
    model: 'crossovered.budget.lines',
    domain: [
      ['crossovered_budget_id.state', '=', ESTADO_APROBADO],
      ['analytic_account_id.name', '=', CUENTA_RRHH],
      ['date_from', '>=', `${anio}-01-01`],
      ['date_from', '<', endExclusive],
    ],
    fields: ['date_from', 'planned_amount', 'practical_amount'],
  });
  // Mes en curso: su presupuesto cuenta proporcional a los días corridos, para no comparar unos días de gasto contra el mes entero.
  const hoy = hoyArgentina();
  const enCurso = mes === mesDe(hoy);
  const diasMes = new Date(Date.UTC(Number(anio), Number(mes.slice(5, 7)), 0)).getUTCDate();
  const fraccion = enCurso ? Number(hoy.slice(8, 10)) / diasMes : 1;
  const plan = lineas.reduce((s, l) => s + l.planned_amount * (l.date_from.slice(0, 7) === mes ? fraccion : 1), 0);
  const real = Math.abs(lineas.reduce((s, l) => s + l.practical_amount, 0));
  if (!(plan > 0)) return { valor: null, detalle: 'No hay presupuesto de RRHH cargado en Odoo para el período' };
  return {
    valor: (real / plan) * 100,
    detalle: `Gasto real $${fmtNum(real)} ÷ presupuesto $${fmtNum(plan)}, enero a ${mes.slice(5, 7)}/${anio}${enCurso ? ' (el mes en curso, proporcional a los días corridos)' : ''} (Odoo: presupuesto aprobado, cuenta analítica ${CUENTA_RRHH})`,
  };
};
