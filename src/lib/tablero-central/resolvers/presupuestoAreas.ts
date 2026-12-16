import { searchReadAll } from '@/lib/odoo/client';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { utilizacionDeAreas, type Apunte, type LineaPresupuesto } from './presupuestoAreasCalc';
import type { Resolver } from './tipos';

/** El presupuesto aprobado ("PRESUPUESTO <año>" validado) es de Frontera Living S.A. */
const EMPRESA = 1;

type M2O = [number, string] | false;

async function datosDelAnio(anio: string) {
  const lineasOdoo = await searchReadAll<{ x_studio_plan_analitico: M2O; general_budget_id: M2O; date_from: string; planned_amount: number }>({
    model: 'crossovered.budget.lines',
    domain: [
      ['crossovered_budget_id.state', '=', 'validate'],
      ['company_id', '=', EMPRESA],
      ['date_from', '>=', `${anio}-01-01`],
      ['date_from', '<=', `${anio}-12-31`],
    ],
    fields: ['x_studio_plan_analitico', 'general_budget_id', 'date_from', 'planned_amount'],
  });
  const lineas: LineaPresupuesto[] = lineasOdoo.map((l) => ({
    area: l.x_studio_plan_analitico ? l.x_studio_plan_analitico[1] : '',
    posicion: l.general_budget_id ? l.general_budget_id[1] : 'Sin posición',
    mes: l.date_from.slice(0, 7),
    monto: l.planned_amount,
  }));
  const posicionIds = [...new Set(lineasOdoo.flatMap((l) => (l.general_budget_id ? [l.general_budget_id[0]] : [])))];
  if (!posicionIds.length) return null;

  const [posiciones, analiticas] = await Promise.all([
    searchReadAll<{ name: string; account_ids: number[] }>({ model: 'account.budget.post', domain: [['id', 'in', posicionIds]], fields: ['name', 'account_ids'] }),
    searchReadAll<{ id: number; plan_id: M2O }>({ model: 'account.analytic.account', domain: [['active', 'in', [true, false]]], fields: ['plan_id'] }),
  ]);
  const posicionDeCuenta = new Map(posiciones.flatMap((p) => p.account_ids.map((c) => [c, p.name] as [number, string])));
  const areaDe = new Map(analiticas.map((a) => [a.id, a.plan_id ? a.plan_id[1] : '']));

  const movs = await searchReadAll<{ date: string; balance: number; account_id: M2O; analytic_distribution: Record<string, number> | false }>({
    model: 'account.move.line',
    domain: [
      ['account_id', 'in', [...posicionDeCuenta.keys()]],
      ['parent_state', '=', 'posted'],
      ['company_id', '=', EMPRESA],
      ['date', '>=', `${anio}-01-01`],
      ['date', '<=', `${anio}-12-31`],
      ['move_id.ref', 'not ilike', 'cierre de resultado'],
    ],
    fields: ['date', 'balance', 'account_id', 'analytic_distribution'],
  });
  const apuntes: Apunte[] = movs.map((m) => ({ mes: m.date.slice(0, 7), cuentaId: m.account_id ? m.account_id[0] : 0, saldo: m.balance, distribucion: m.analytic_distribution }));
  return { lineas, apuntes, posicionDeCuenta, areaDe };
}

// Las dos tarjetas piden el mismo año a la vez: se comparte la lectura en curso.
const enCursoPorAnio = new Map<string, ReturnType<typeof datosDelAnio>>();
function leerAnio(anio: string) {
  let p = enCursoPorAnio.get(anio);
  if (!p) {
    p = datosDelAnio(anio).finally(() => enCursoPorAnio.delete(anio));
    enCursoPorAnio.set(anio, p);
  }
  return p;
}

/**
 * Utilización del presupuesto del área (%) en el mes: gasto contable ÷ presupuesto. El presupuesto son las líneas de Odoo del
 * presupuesto aprobado cuyo "Plan analítico" es el área; el real, los asientos de las cuentas de esas posiciones repartidos por su
 * distribución analítica (el "importe práctico" de Odoo no sirve: en las líneas sin cuenta analítica repite el total de la empresa).
 */
const presupuestoDe =
  (...areas: string[]): Resolver =>
  async ({ mes }) => {
    const hoy = hoyArgentina();
    if (mes > mesDe(hoy)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
    const datos = await leerAnio(mes.slice(0, 4));
    if (!datos) return { valor: null, detalle: 'No hay presupuesto aprobado de ese año en Odoo' };
    const enCurso = mes === mesDe(hoy);
    const diasMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
    const fraccion = enCurso ? Number(hoy.slice(8, 10)) / diasMes : 1;
    const u = utilizacionDeAreas(areas, mes, fraccion, datos.lineas, datos.apuntes, datos.posicionDeCuenta, datos.areaDe);
    if (u.plan <= 0) return { valor: null, detalle: 'El área no tiene presupuesto cargado para el mes' };
    const M = (n: number) => `$${(n / 1e6).toFixed(1)} M`;
    const pasadas = u.desvios.slice(0, 3).map((d) => `${d.posicion} ${M(d.real)} de ${M(d.plan)}`);
    return {
      valor: (u.real / u.plan) * 100,
      secundario: {
        etiqueta: 'Acumulado año',
        texto: u.planAcum > 0 ? `${((u.realAcum / u.planAcum) * 100).toFixed(1)}%` : '—',
        ayuda: `Gasto ${M(u.realAcum)} de ${M(u.planAcum)} presupuestados de enero a este mes.`,
      },
      detalle: `Gasto ${M(u.real)} de ${M(u.plan)} presupuestados${enCurso ? ' (presupuesto proporcional a los días corridos)' : ''}.${pasadas.length ? ` Más pasadas: ${pasadas.join('; ')}.` : ''}`,
    };
  };

export const presupuestoComercial = presupuestoDe('COMERCIAL', 'DISEÑO');
export const presupuestoProduccion = presupuestoDe('PRODUCCION');
