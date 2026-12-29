/** Cálculo puro de la utilización del presupuesto por área (presupuesto vs real de un mes y acumulado del año). */
import { mesAnterior } from '@/lib/calidad-sgc-mes';

/** El mes en curso todavía no tiene los gastos cargados: se muestra el anterior. */
export const mesAMostrar = (pedido: string, actual: string) => (pedido === actual ? mesAnterior(pedido) : pedido);

export const notaMesCerrado = (pedido: string, mes: string) =>
  pedido === mes ? '' : `Último mes cerrado: ${mes.slice(5, 7)}/${mes.slice(0, 4)} (los gastos de este mes todavía no están cargados). `;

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
