/** Cálculo puro de la utilización del presupuesto por área (presupuesto vs real de un mes y acumulado del año). */
import { mesAnterior } from '@/lib/calidad-sgc-mes';
import { mesesDelPeriodo } from '../periodo';

/** El mes en curso todavía no tiene los gastos cargados: se muestra el anterior. */
export const mesAMostrar = (pedido: string, actual: string) => (pedido === actual ? mesAnterior(pedido) : pedido);

export const notaMesCerrado = (pedido: string, mes: string) =>
  pedido === mes ? '' : `Último mes cerrado: ${mes.slice(5, 7)}/${mes.slice(0, 4)} (los gastos de este mes todavía no están cargados). `;

/**
 * % usado del trimestre y del año del mes pedido, como gasto total ÷ presupuesto total hasta `cerrado` (el último mes cerrado).
 * null si en ese trimestre o año todavía no hay ningún mes cerrado (ej. enero en curso).
 */
export function periodosPresupuesto(pedido: string, cerrado: string, del: (mes: string) => { plan: number; real: number }): { trimestre: number | null; acumulado: number | null } {
  const pct = (periodo: 'trimestre' | 'acumulado') => {
    let plan = 0;
    let real = 0;
    for (const m of mesesDelPeriodo(periodo, pedido).filter((x) => x <= cerrado)) {
      const u = del(m);
      plan += u.plan;
      real += u.real;
    }
    return plan > 0 ? (real / plan) * 100 : null;
  };
  return { trimestre: pct('trimestre'), acumulado: pct('acumulado') };
}

export interface LineaPresupuesto {
  area: string;
  posicion: string;
  mes: string; // yyyy-MM
  monto: number;
}

export interface Apunte {
  mes: string; // yyyy-MM
  cuentaId: number;
  /** Debe − haber: el gasto es positivo. */
  saldo: number;
  /** analytic_distribution de Odoo: {"9": 100} o {"9,120": 100} (una cuenta por plan). */
  distribucion: Record<string, number> | false;
}

/**
 * Desde 2027 el presupuesto es solo costo fijo: la mano de obra directa pertenece a la contribución. Como comparte cuenta con la
 * indirecta, se saca del gasto la parte de los asientos de sueldos asignada a una cuenta analítica directa (Colchones, Living, Espumado).
 */
export function sacarManoObraDirecta(apuntes: Apunte[], cuentasSueldos: Set<number>, analiticasDirectas: Set<number>): { apuntes: Apunte[]; directa: { mes: string; monto: number }[] } {
  const quedan: Apunte[] = [];
  const directa: { mes: string; monto: number }[] = [];
  for (const a of apuntes) {
    const partes = Object.entries(a.distribucion || {});
    const esDirecta = ([clave]: [string, number]) => clave.split(',').some((id) => analiticasDirectas.has(Number(id)));
    const pct = cuentasSueldos.has(a.cuentaId) ? partes.filter(esDirecta).reduce((s, [, p]) => s + p, 0) : 0;
    if (!pct) {
      quedan.push(a);
      continue;
    }
    directa.push({ mes: a.mes, monto: (a.saldo * pct) / 100 });
    const resto = partes.filter((p) => !esDirecta(p));
    if (resto.length) quedan.push({ ...a, distribucion: Object.fromEntries(resto) });
  }
  return { apuntes: quedan, directa };
}

export interface Desvio {
  posicion: string;
  plan: number;
  real: number;
}

export interface Utilizacion {
  plan: number;
  real: number;
  planAcum: number;
  realAcum: number;
  /** Posiciones del mes que más se pasan del presupuesto. */
  desvios: Desvio[];
  /** Todas las posiciones del mes. */
  posiciones: Desvio[];
}

/**
 * `areaDe` da el área (plan analítico) de una cuenta analítica. `fraccion` es la parte del mes elegido ya transcurrida:
 * solo reduce el presupuesto de ese mes, para no comparar unos días de gasto contra el mes entero.
 */
export function utilizacionDeAreas(
  areas: string[],
  mes: string,
  fraccion: number,
  lineas: LineaPresupuesto[],
  apuntes: Apunte[],
  posicionDeCuenta: Map<number, string>,
  areaDe: Map<number, string>,
): Utilizacion {
  const desde = `${mes.slice(0, 4)}-01`;
  const u: Utilizacion = { plan: 0, real: 0, planAcum: 0, realAcum: 0, desvios: [], posiciones: [] };
  const porPosicion = new Map<string, Desvio>();
  const fila = (posicion: string) => {
    let d = porPosicion.get(posicion);
    if (!d) porPosicion.set(posicion, (d = { posicion, plan: 0, real: 0 }));
    return d;
  };
  for (const l of lineas) {
    if (!areas.includes(l.area) || l.mes < desde || l.mes > mes) continue;
    const monto = l.monto * (l.mes === mes ? fraccion : 1);
    u.planAcum += monto;
    if (l.mes === mes) {
      u.plan += monto;
      fila(l.posicion).plan += monto;
    }
  }
  for (const a of apuntes) {
    if (a.mes < desde || a.mes > mes) continue;
    for (const [clave, pct] of Object.entries(a.distribucion || {})) {
      // Si la clave trae varias cuentas (una por plan), cuenta solo la primera que sea de un área pedida.
      if (!clave.split(',').some((id) => areas.includes(areaDe.get(Number(id)) ?? ''))) continue;
      const monto = (a.saldo * pct) / 100;
      u.realAcum += monto;
      if (a.mes === mes) {
        u.real += monto;
        fila(posicionDeCuenta.get(a.cuentaId) ?? 'Sin posición').real += monto;
      }
    }
  }
  u.posiciones = [...porPosicion.values()];
  u.desvios = u.posiciones.filter((d) => d.real > d.plan).sort((a, b) => b.real - b.plan - (a.real - a.plan));
  return u;
}
