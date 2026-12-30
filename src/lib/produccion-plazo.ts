import { acumular, promedioDias, type MesEntrega } from './pedido-remito';

/**
 * Cumplimiento de plazo de producción: días corridos desde la fecha del pedido hasta el fin de la orden de producción.
 * Lógica pura, sin Odoo. Solo sillones y colchones; fuera de plazo = MÁS días que el límite del mes.
 * El límite es flexible: días promedio de pedido a remito del mes (ponderado por unidades) + un margen fijo por familia.
 */
export type FamiliaPlazo = 'sillones' | 'colchones';
export const FAMILIAS_PLAZO: [FamiliaPlazo, string][] = [['sillones', 'Sillones'], ['colchones', 'Colchones']];
/** Días que se suman al promedio del mes para armar el límite. */
export const MARGEN_DIAS: Record<FamiliaPlazo, number> = { sillones: 15, colchones: 10 };

export interface LimitePlazo {
  /** Días promedio de pedido a remito, ponderados por unidades. */
  promedio: number;
  /** Mes del que sale el promedio: el mismo, o el último con remitos si ese mes todavía no tiene. */
  mesPromedio: string;
  /** promedio + margen, sin redondear. */
  dias: number;
}
/** Límite por mes 'YYYY-MM' y familia; null = no hay remitos para calcularlo. */
export type LimitesPlazo = Record<string, Record<FamiliaPlazo, LimitePlazo | null>>;

export function calcularLimites(meses: string[], entregas: MesEntrega[]): LimitesPlazo {
  const orden = [...entregas].sort((a, b) => b.mes.localeCompare(a.mes));
  const limite = (mes: string, familia: FamiliaPlazo): LimitePlazo | null => {
    for (const e of orden) {
      if (e.mes > mes) continue;
      const promedio = promedioDias(acumular([e], (f) => f.familia === familia));
      if (promedio !== null) return { promedio, mesPromedio: e.mes, dias: promedio + MARGEN_DIAS[familia] };
    }
    return null;
  };
  return Object.fromEntries(meses.map((m) => [m, { sillones: limite(m, 'sillones'), colchones: limite(m, 'colchones') }]));
}

/** Cada orden se mide con el límite del mes en que terminó de fabricarse. */
export const limiteDe = (o: Pick<OrdenPlazo, 'familia' | 'cierre'>, limites: LimitesPlazo): LimitePlazo | null => limites[o.cierre.slice(0, 7)]?.[o.familia] ?? null;

/** Orden de producción terminada y fabricada para un pedido de venta. */
export interface OrdenPlazo {
  mo: string;
  pedido: string;
  producto: string;
  familia: FamiliaPlazo;
  fechaPedido: string;
  cierre: string;
  dias: number;
  cant: number;
}

/** Pedidos de venta citados en el origen de la orden de producción (S12345). */
export const pedidosDeOrigen = (origin: string | false | null | undefined): string[] => (origin || '').match(/\bS\d+\b/g) ?? [];

export const diasEntre = (desde: string, hasta: string) => Math.max(0, Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000));

export interface Resumen {
  total: number;
  fuera: number;
}

export function resumir(ordenes: Pick<OrdenPlazo, 'familia' | 'dias' | 'cant' | 'cierre'>[], limites: LimitesPlazo): Record<FamiliaPlazo, Resumen> {
  const r: Record<FamiliaPlazo, Resumen> = { sillones: { total: 0, fuera: 0 }, colchones: { total: 0, fuera: 0 } };
  for (const o of ordenes) {
    const limite = limiteDe(o, limites);
    if (!limite) continue;
    r[o.familia].total += o.cant;
    if (o.dias > limite.dias) r[o.familia].fuera += o.cant;
  }
  return r;
}

export const fueraDePlazo = (ordenes: OrdenPlazo[], limites: LimitesPlazo): OrdenPlazo[] =>
  ordenes.filter((o) => o.dias > (limiteDe(o, limites)?.dias ?? Infinity)).sort((a, b) => b.dias - a.dias || b.cant - a.cant);
