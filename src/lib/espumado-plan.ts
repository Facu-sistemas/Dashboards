import { BLOQUES_CATALOGO, bloqueKey, stockIdeal } from './espumado-catalogo';
import type { EspumadoStockFila } from './espumado-stock';
import type { PlanLinea } from './supabase/espumado-plan';

export interface PlanFila {
  tipo: string;
  medida: string;
  kgUnidad: number;
  /** Bloques que piden los cortes de poliéster, uno por día del rango (en el mismo orden que `dias`). */
  corte: number[];
  corteTotal: number;
  /** Stock al cierre del último día cargado. */
  stock: number;
  ideal: number;
  /** Lo que falta para llegar al stock ideal: max(0, ideal − stock). */
  kanban: number;
  agrega: number;
  venta: number;
  /** Corte (todos los días) + kanban + agrega + venta. */
  total: number;
  totalKg: number;
}

/** Plan del espumador para un rango de días de corte (los extras «agrega» y «venta» se guardan en el primer día). */
export function calcularPlan(lineas: PlanLinea[], dias: string[], stock: EspumadoStockFila[]): PlanFila[] {
  const suma = (origen: PlanLinea['origen'], tipo: string, medida: string, fecha: string) =>
    lineas
      .filter((l) => l.origen === origen && l.tipo === tipo && l.medida === medida && l.fecha === fecha)
      .reduce((a, l) => a + l.bloques, 0);
  const stockPorKey = new Map(stock.map((f) => [bloqueKey(f.tipo, f.medida), f.final]));

  return BLOQUES_CATALOGO.map((b) => {
    const corte = dias.map((d) => suma('corte', b.tipo, b.medida, d));
    const corteTotal = corte.reduce((a, n) => a + n, 0);
    const agrega = suma('agrega', b.tipo, b.medida, dias[0]!);
    const venta = suma('venta', b.tipo, b.medida, dias[0]!);
    const s = stockPorKey.get(bloqueKey(b.tipo, b.medida)) ?? 0;
    const ideal = stockIdeal(b.tipo, b.medida);
    const kanban = Math.max(0, ideal - s);
    const total = corteTotal + kanban + agrega + venta;
    return { tipo: b.tipo, medida: b.medida, kgUnidad: b.kgUnidad, corte, corteTotal, stock: s, ideal, kanban, agrega, venta, total, totalKg: Math.round(total * b.kgUnidad) };
  });
}

/**
 * Reglas de capacidad de espumado, de la hoja «LIMITES - ALERTA DE CANTIDAD A P» de la planilla de planificación:
 * el límite es de 70 bloques cada dos días de corte (210 por semana de 6 días), repartidos en 48 colchones, 15 cilindros, 4 living y 3 de venta.
 * La alerta operativa es el 90 % (63 bloques cada dos días, el valor que usa la hoja «DIAS A PRODUCIR»). Para un rango de otra cantidad
 * de días se escala en proporción (35 por día de corte).
 */
export const LIMITE_POR_DIA = { total: 35, colchones: 24, cilindros: 7.5, living: 2, venta: 1.5 } as const;
export const PORCENTAJE_OPERATIVO = 0.9;

export type EstadoLimite = 'ok' | 'cerca' | 'pasado';

export interface LimiteParte {
  nombre: string;
  valor: number;
  limite: number;
  estado: EstadoLimite;
  ayuda: string;
}

export interface LimiteEspumado {
  dias: number;
  total: number;
  /** Tope de la hoja (70 cada dos días). */
  tope: number;
  /** Alerta operativa: 90 % del tope. */
  operativo: number;
  estado: EstadoLimite;
  partes: LimiteParte[];
}

function estadoDe(valor: number, tope: number): EstadoLimite {
  if (valor > tope) return 'pasado';
  if (valor > tope * PORCENTAJE_OPERATIVO) return 'cerca';
  return 'ok';
}

/** Compara lo que hay para producir con el límite de espumado del rango (verde hasta el 90 %, amarillo hasta el tope, rojo si lo pasa). */
export function evaluarLimite(filas: PlanFila[], dias: number): LimiteEspumado {
  const n = Math.max(1, dias);
  const total = filas.reduce((a, f) => a + f.total, 0);
  const cilindros = filas.filter((f) => /^cilindro/i.test(f.tipo)).reduce((a, f) => a + f.total, 0);
  const venta = filas.reduce((a, f) => a + f.venta, 0);
  const colchones = total - cilindros - venta;
  const tope = LIMITE_POR_DIA.total * n;
  const parte = (nombre: string, valor: number, porDia: number, ayuda: string): LimiteParte => {
    const limite = porDia * n;
    return { nombre, valor, limite, estado: estadoDe(valor, limite), ayuda };
  };
  return {
    dias: n,
    total,
    tope,
    operativo: tope * PORCENTAJE_OPERATIVO,
    estado: estadoDe(total, tope),
    partes: [
      parte('Colchones y living', colchones, LIMITE_POR_DIA.colchones + LIMITE_POR_DIA.living, 'Todo lo que no es cilindro ni venta. La hoja reserva 48 de colchones y 4 de living cada dos días.'),
      parte('Cilindros', cilindros, LIMITE_POR_DIA.cilindros, 'Bloques CILINDRO (blanco, celeste, alto). La hoja admite 15 cada dos días.'),
      parte('Venta', venta, LIMITE_POR_DIA.venta, 'Lo cargado en «Venta de bloques». La hoja admite 3 cada dos días.'),
    ],
  };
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
