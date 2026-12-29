import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { getArgentinaTodayIso } from './oee';
import { CUENTAS_MO, CUENTAS_SUELDOS_PRODUCCION, PLAN_SUELDOS_POR_AREA_DESDE, unDeSector } from '@/lib/estado-resultados-calc';
import { sacarManoObraDirecta, utilizacionDeAreas, type Apunte, type Desvio, type LineaPresupuesto } from '@/lib/tablero-central/resolvers/presupuestoAreasCalc';
import type { EmpresaFinanzas } from './reference';

/**
 * Presupuesto contra gasto por área. Lo usan Finanzas > Presupuestos y las tarjetas de presupuesto del Tablero central, para que
 * den el mismo número. Presupuesto: líneas de Odoo (crossovered.budget.lines), con el "Plan analítico" como área. Gasto: asientos
 * de las cuentas de esas posiciones, repartidos por su distribución analítica (el "importe práctico" de Odoo no sirve: en las
 * líneas sin cuenta analítica repite el total de la empresa). Solo lectura.
 * Desde 2027 el presupuesto es solo costo fijo: la mano de obra directa se saca del gasto (ver `sacarManoObraDirecta`).
 */

/** Cuentas analíticas que además se miden solas dentro de su área. */
export const SUBAREAS = ['RECURSOS HUMANOS', 'FINANZAS', 'GASTOS GENERALES', 'DIRECTORIO'];

/** Frontera Living usa el presupuesto aprobado; la empresa Presupuesto todavía lo tiene confirmado sin validar. */
const PRESUPUESTOS = [
  { id: 'frontera', empresa: 1, estados: ['validate'] },
  { id: 'presupuesto', empresa: 2, estados: ['validate', 'confirm'] },
] as const;

type M2O = [number, string] | false;

export async function datosPresupuesto(anio: string, empresa: EmpresaFinanzas) {
  return withTtlCache(`presupuesto-areas:${anio}:${empresa}`, 10 * 60 * 1000, () => leer(anio, empresa));
}

async function leer(anio: string, empresa: EmpresaFinanzas) {
  const elegidos = PRESUPUESTOS.filter((p) => empresa === 'ambas' || p.id === empresa);
  const companyIds = elegidos.map((p) => p.empresa);
  const porEmpresa = await Promise.all(
    elegidos.map((p) =>
      searchReadAll<{ x_studio_plan_analitico: M2O; analytic_account_id: M2O; general_budget_id: M2O; date_from: string; planned_amount: number }>({
        model: 'crossovered.budget.lines',
        domain: [
          ['crossovered_budget_id.state', 'in', [...p.estados]],
          ['company_id', '=', p.empresa],
          ['date_from', '>=', `${anio}-01-01`],
          ['date_from', '<=', `${anio}-12-31`],
        ],
        fields: ['x_studio_plan_analitico', 'analytic_account_id', 'general_budget_id', 'date_from', 'planned_amount'],
      }),
    ),
  );
  const lineasOdoo = porEmpresa.flat();
  const linea = (l: (typeof lineasOdoo)[number], area: string): LineaPresupuesto => ({
    area,
    posicion: l.general_budget_id ? l.general_budget_id[1] : 'Sin posición',
    mes: l.date_from.slice(0, 7),
    monto: l.planned_amount,
  });
  const lineas = lineasOdoo.map((l) => linea(l, l.x_studio_plan_analitico ? l.x_studio_plan_analitico[1] : ''));
  const lineasSub = lineasOdoo.flatMap((l) => (l.analytic_account_id && SUBAREAS.includes(l.analytic_account_id[1]) ? [linea(l, l.analytic_account_id[1])] : []));
  const posicionIds = [...new Set(lineasOdoo.flatMap((l) => (l.general_budget_id ? [l.general_budget_id[0]] : [])))];
  if (!posicionIds.length) return null;

  const [posiciones, analiticas] = await Promise.all([
    searchReadAll<{ name: string; account_ids: number[] }>({ model: 'account.budget.post', domain: [['id', 'in', posicionIds]], fields: ['name', 'account_ids'] }),
    searchReadAll<{ id: number; name: string; plan_id: M2O }>({ model: 'account.analytic.account', domain: [['active', 'in', [true, false]]], fields: ['name', 'plan_id'] }),
  ]);
  const posicionDeCuenta = new Map(posiciones.flatMap((p) => p.account_ids.map((c) => [c, p.name] as [number, string])));
  const areaDe = new Map(analiticas.map((a) => [a.id, a.plan_id ? a.plan_id[1] : '']));
  const subDe = new Map(analiticas.map((a) => [a.id, a.name]));

  const movs = await searchReadAll<{ date: string; balance: number; account_id: M2O; analytic_distribution: Record<string, number> | false }>({
    model: 'account.move.line',
    domain: [
      ['account_id', 'in', [...posicionDeCuenta.keys()]],
      ['parent_state', '=', 'posted'],
      ['company_id', 'in', companyIds],
      ['date', '>=', `${anio}-01-01`],
      ['date', '<=', `${anio}-12-31`],
      ['move_id.ref', 'not ilike', 'cierre de resultado'],
    ],
    fields: ['date', 'balance', 'account_id', 'analytic_distribution'],
  });
  const todos: Apunte[] = movs.map((m) => ({ mes: m.date.slice(0, 7), cuentaId: m.account_id ? m.account_id[0] : 0, saldo: m.balance, distribucion: m.analytic_distribution }));
  if (`${anio}-01` < PLAN_SUELDOS_POR_AREA_DESDE) return { lineas, lineasSub, apuntes: todos, directa: null, posicionDeCuenta, areaDe, subDe };
  // «Trabajos de terceros» también es mano de obra en el ER, pero Anto lo presupuesta como costo fijo: se queda.
  const codigos = [...CUENTAS_SUELDOS_PRODUCCION, ...CUENTAS_MO.filter((c) => c.startsWith('4.2.0.90.')), '4.2.0.90.002'];
  const cuentas = await searchReadAll<{ id: number }>({ model: 'account.account', domain: [['code', 'in', codigos], ['id', 'in', [...posicionDeCuenta.keys()]]], fields: ['code'] });
  const directas = new Set(analiticas.filter((a) => a.plan_id && a.plan_id[1] === 'PRODUCCION' && unDeSector(a.name)).map((a) => a.id));
  const { apuntes, directa } = sacarManoObraDirecta(todos, new Set(cuentas.map((c) => c.id)), directas);
  return { lineas, lineasSub, apuntes, directa, posicionDeCuenta, areaDe, subDe };
}

export interface MesArea {
  plan: number;
  real: number;
  posiciones: Desvio[];
}

export interface AreaPresupuesto {
  clave: string;
  /** Cuenta analítica que ya está dentro de un área: no se suma en el total. */
  esSub: boolean;
  meses: MesArea[];
}

export interface PresupuestoAreas {
  year: number;
  hoy: string;
  empresa: EmpresaFinanzas;
  areas: AreaPresupuesto[];
  /** Gasto en cuentas presupuestadas sin distribución analítica de ningún área, por mes. */
  sinArea: number[];
  /** Mano de obra directa de Producción que no se cuenta como gasto (desde 2027), por mes. null = ese año sí entra en el presupuesto. */
  manoObraDirecta: number[] | null;
}

/** El mes en curso presupuesta solo los días corridos; los meses que no empezaron van enteros y sin gasto. */
export async function getPresupuestoAreas(year: number, empresa: EmpresaFinanzas): Promise<PresupuestoAreas> {
  const hoy = getArgentinaTodayIso();
  const datos = await datosPresupuesto(String(year), empresa);
  if (!datos) return { year, hoy, empresa, areas: [], sinArea: Array(12).fill(0), manoObraDirecta: null };
  const meses = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const fraccion = (mes: string) => (mes === hoy.slice(0, 7) ? Number(hoy.slice(8, 10)) / new Date(Date.UTC(year, Number(mes.slice(5, 7)), 0)).getUTCDate() : 1);
  const area = (clave: string, esSub: boolean): AreaPresupuesto => ({
    clave,
    esSub,
    meses: meses.map((mes) => {
      const u = utilizacionDeAreas([clave], mes, fraccion(mes), esSub ? datos.lineasSub : datos.lineas, datos.apuntes, datos.posicionDeCuenta, esSub ? datos.subDe : datos.areaDe);
      return { plan: u.plan, real: u.real, posiciones: u.posiciones };
    }),
  });
  const claves = (l: LineaPresupuesto[]) => [...new Set(l.map((x) => x.area).filter(Boolean))].sort();
  const conArea = new Set(claves(datos.lineas));
  const sinArea = Array<number>(12).fill(0);
  for (const a of datos.apuntes) {
    const asignado = Object.keys(a.distribucion || {}).some((k) => k.split(',').some((id) => conArea.has(datos.areaDe.get(Number(id)) ?? '')));
    if (!asignado) sinArea[Number(a.mes.slice(5, 7)) - 1]! += a.saldo;
  }
  const manoObraDirecta = datos.directa && meses.map((mes) => datos.directa!.reduce((s, d) => (d.mes === mes ? s + d.monto : s), 0));
  return { year, hoy, empresa, manoObraDirecta, areas: [...claves(datos.lineas).map((c) => area(c, false)), ...claves(datos.lineasSub).map((c) => area(c, true))], sinArea };
}
