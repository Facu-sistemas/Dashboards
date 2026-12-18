import { BLOQUES_CATALOGO, bloqueKey, stockIdeal } from './espumado-catalogo';
import type { EspumadoStockFila } from './espumado-stock';
import type { PlanLinea } from './supabase/espumado-plan';

export interface PlanFila {
  tipo: string;
  medida: string;
  kgUnidad: number;
  /** Bloques que piden los cortes de poliéster, por día (dia1 / dia2). */
  corte1: number;
  corte2: number;
  /** Stock al cierre del último día cargado. */
  stock: number;
  ideal: number;
  /** Lo que falta para llegar al stock ideal: max(0, ideal − stock). */
  kanban: number;
  agrega: number;
  venta: number;
  /** Corte (los dos días) + kanban + agrega + venta. */
  total: number;
  totalKg: number;
}

/** Plan del espumador (los extras «agrega» y «venta» se guardan en el día 1): lo que piden los cortes de los dos días + lo que falta para el stock ideal + lo que se agrega + lo que se vende. */
export function calcularPlan(lineas: PlanLinea[], dia1: string, dia2: string, stock: EspumadoStockFila[]): PlanFila[] {
  const suma = (origen: PlanLinea['origen'], tipo: string, medida: string, fecha?: string) =>
    lineas
      .filter((l) => l.origen === origen && l.tipo === tipo && l.medida === medida && (fecha === undefined || l.fecha === fecha))
      .reduce((a, l) => a + l.bloques, 0);
  const stockPorKey = new Map(stock.map((f) => [bloqueKey(f.tipo, f.medida), f.final]));

  return BLOQUES_CATALOGO.map((b) => {
    const corte1 = suma('corte', b.tipo, b.medida, dia1);
    const corte2 = suma('corte', b.tipo, b.medida, dia2);
    const agrega = suma('agrega', b.tipo, b.medida, dia1);
    const venta = suma('venta', b.tipo, b.medida, dia1);
    const s = stockPorKey.get(bloqueKey(b.tipo, b.medida)) ?? 0;
    const ideal = stockIdeal(b.tipo, b.medida);
    const kanban = Math.max(0, ideal - s);
    const total = corte1 + corte2 + kanban + agrega + venta;
    return { tipo: b.tipo, medida: b.medida, kgUnidad: b.kgUnidad, corte1, corte2, stock: s, ideal, kanban, agrega, venta, total, totalKg: Math.round(total * b.kgUnidad) };
  });
}

export interface ConsumoFila {
  tipo: string;
  medida: string;
  /** Unidades consumidas (colchones + living) en el período. */
  consumo: number;
  kg: number;
  /** Días del período con consumo de esta medida. */
  diasConConsumo: number;
  /** Promedio por día corrido del período. */
  porDia: number;
  stock: number;
  ideal: number;
}
