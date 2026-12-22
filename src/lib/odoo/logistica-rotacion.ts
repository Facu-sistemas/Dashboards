import { readGroup, searchReadAll } from './client';
import type { OdooDomain } from './types';
import { conCachePersistente } from '@/lib/cache-persistente';
import { addDaysIso, monthBounds } from '@/lib/date';
import { COLCHONES_CATEG_IDS, LIVING_CATEG_IDS, getArgentinaTodayIso } from './oee';

/**
 * Rotación del stock de producto final (Logística > Rotación de stock y LOG-04 del Tablero central). Solo lectura.
 *
 * Para cada producto final (colchones, bases, sillones y reventa):
 *  - Stock y valor a costo al corte = suma de las capas de valoración (stock.valuation.layer) hasta esa fecha, igual que Ajustes de inventario.
 *  - Consumo diario = unidades vendidas (pedidos de venta confirmados, por fecha del pedido) en los 90 días anteriores al corte ÷ 90.
 *  - Cobertura (días de rotación) = stock ÷ consumo diario. Sin ventas en los 90 días = "sin movimiento" (cobertura infinita).
 * Un producto es de rotación lenta si tiene stock y su cobertura es de 90 días o más (o no tuvo movimiento). Lo que cuesta tenerlo
 * parado = su valor a costo × tasa financiera anual (29 %, la de la planilla de rentabilidad) ÷ 12 por mes.
 */

/** Categoría "Reventa" de Odoo (la misma que usa Gerencia); se incluye con sus subcategorías. */
const REVENTA_CATEG_ID = 11;
const PF_CATEG_IDS = [...COLCHONES_CATEG_IDS, ...LIVING_CATEG_IDS, REVENTA_CATEG_ID];
const VENTANA_DIAS = 90;
/** Desde cuántos días de cobertura un producto cuenta como de rotación lenta. */
export const DIAS_ROTACION_LENTA = 90;
/** Umbrales de cobertura que se pueden elegir en la pestaña (el indicador LOG-04 del Tablero central usa siempre 90). */
export const UMBRALES_DIAS = [30, 60, 90, 120, 150, 180] as const;
/** Tasa financiera anual de la planilla de rentabilidad (hoja "Costo financiero": "Tasa anual 29%"). */
export const TASA_FINANCIERA_ANUAL = 0.29;
/** Mismo corte que Ajustes de inventario: capas con valor absurdo (corruptas) que rompen cualquier suma. */
const MAX_VALUE = 1e12;
const ARG_UTC_OFFSET_H = 3;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

const utcInicioDia = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;
const mesActual = () => getArgentinaTodayIso().slice(0, 7);

export type EstadoRotacion = 'sin-movimiento' | 'lenta' | 'normal';

export interface ProductoRotacion {
  id: number;
  nombre: string;
  /** Categoría de producto en Odoo (ruta completa sin el "All /" inicial, ej. "Colchones / Espuma"). */
  categoria: string;
  stock: number;
  /** A costo, suma de las capas de valoración. */
  valor: number;
  ventas90: number;
  consumoDiario: number;
  /** Días de rotación = stock ÷ consumo diario; null si no hubo ventas en la ventana. */
  coberturaDias: number | null;
  estado: EstadoRotacion;
}

export interface RotacionMes {
  mes: string;
  /** Último día incluido en el corte ('YYYY-MM-DD'): hoy en el mes en curso, fin de mes en los cerrados. */
  corte: string;
  futuro: boolean;
  /** Productos con stock, de mayor a menor rotación (menor cobertura primero, sin movimiento al final). */
  productos: ProductoRotacion[];
  valorTotal: number;
  /** Valor a costo de los productos con 90+ días de cobertura o sin movimiento. */
  valorLento: number;
  valorSinMovimiento: number;
  pctLento: number | null;
  productosLentos: number;
  /** Costo financiero de tener ese stock parado: valor × tasa anual ÷ 12. */
  costoFinancieroMensual: number;
}

interface GrupoProducto extends Record<string, unknown> {
  product_id: [number, string] | false;
  quantity: number;
  value: number;
  product_uom_qty: number;
}

export function getRotacionMes(mes: string): Promise<RotacionMes> {
  return conCachePersistente('rotacion6', mes, mes < mesActual() ? TTL_CERRADO_MS : TTL_ABIERTO_MS, () => compute(mes));
}

async function compute(mes: string): Promise<RotacionMes> {
  const hoy = getArgentinaTodayIso();
  const { endExclusive } = monthBounds(mes);
  const vacio: RotacionMes = { mes, corte: hoy, futuro: mes > hoy.slice(0, 7), productos: [], valorTotal: 0, valorLento: 0, valorSinMovimiento: 0, pctLento: null, productosLentos: 0, costoFinancieroMensual: 0 };
  if (vacio.futuro) return vacio;

  const enCurso = mes === hoy.slice(0, 7);
  const corteExclusive = enCurso ? addDaysIso(hoy, 1) : endExclusive;
  const corte = addDaysIso(corteExclusive, -1);
  const desdeVentana = addDaysIso(corteExclusive, -VENTANA_DIAS);
  // Pedidos confirmados por fecha del pedido: el mismo criterio de ventas de Gerencia.
  const ventana: OdooDomain = [['order_id.state', '=', 'sale'], ['order_id.date_order', '>=', utcInicioDia(desdeVentana)], ['order_id.date_order', '<', utcInicioDia(corteExclusive)]];

  const [capas, lineas] = await Promise.all([
    readGroup({
      model: 'stock.valuation.layer',
      domain: [['product_id.categ_id', 'child_of', PF_CATEG_IDS], ['create_date', '<', utcInicioDia(corteExclusive)], ['value', '<', MAX_VALUE], ['value', '>', -MAX_VALUE]],
      fields: ['quantity', 'value'],
      groupBy: ['product_id'],
      lazy: false,
    }),
    readGroup({
      model: 'sale.order.line',
      domain: [...ventana, ['product_id.categ_id', 'child_of', PF_CATEG_IDS]],
      fields: ['product_uom_qty'],
      groupBy: ['product_id'],
      lazy: false,
    }),
  ]);

  const ventas = new Map<number, number>();
  for (const g of lineas as unknown as GrupoProducto[]) if (g.product_id) ventas.set(g.product_id[0], (ventas.get(g.product_id[0]) ?? 0) + (Number(g.product_uom_qty) || 0));

  const conStock = (capas as unknown as GrupoProducto[]).filter((g) => g.product_id && (Number(g.quantity) || 0) > 0.0001);
  const nombres = new Map<number, string>();
  const categorias = new Map<number, string>();
  if (conStock.length) {
    const rows = await searchReadAll<{ id: number; display_name: string; categ_id: [number, string] | false }>({
      model: 'product.product',
      domain: [['id', 'in', conStock.map((g) => (g.product_id as [number, string])[0])]],
      fields: ['display_name', 'categ_id'],
      context: { active_test: false },
    });
    for (const r of rows) {
      nombres.set(r.id, r.display_name);
      categorias.set(r.id, r.categ_id ? r.categ_id[1].replace(/^All\s*\/\s*/i, '').trim() : 'Sin categoría');
    }
  }

  const productos: ProductoRotacion[] = conStock.map((g) => {
    const [id, nombreCorto] = g.product_id as [number, string];
    const stock = Number(g.quantity) || 0;
    const ventas90 = Math.max(0, ventas.get(id) ?? 0);
    const consumoDiario = ventas90 / VENTANA_DIAS;
    const coberturaDias = consumoDiario > 0 ? stock / consumoDiario : null;
    const estado: EstadoRotacion = coberturaDias === null ? 'sin-movimiento' : coberturaDias >= DIAS_ROTACION_LENTA ? 'lenta' : 'normal';
    return { id, nombre: nombres.get(id) ?? nombreCorto, categoria: categorias.get(id) ?? 'Sin categoría', stock, valor: Number(g.value) || 0, ventas90, consumoDiario, coberturaDias, estado };
  });
  // Mayor a menor rotación: menos días de cobertura primero; los sin movimiento, al final (por valor).
  productos.sort((a, b) => (a.coberturaDias === null ? 1 : 0) - (b.coberturaDias === null ? 1 : 0) || (a.coberturaDias ?? 0) - (b.coberturaDias ?? 0) || b.valor - a.valor);

  const lentos = productos.filter((p) => p.estado !== 'normal');
  const valorTotal = productos.reduce((a, p) => a + p.valor, 0);
  const valorLento = lentos.reduce((a, p) => a + p.valor, 0);
  return {
    ...vacio,
    corte,
    productos,
    valorTotal,
    valorLento,
    valorSinMovimiento: productos.filter((p) => p.estado === 'sin-movimiento').reduce((a, p) => a + p.valor, 0),
    pctLento: valorTotal > 0 ? (valorLento / valorTotal) * 100 : null,
    productosLentos: lentos.length,
    costoFinancieroMensual: (valorLento * TASA_FINANCIERA_ANUAL) / 12,
  };
}

export interface PuntoRotacion {
  mes: string;
  valorTotal: number;
  valorLento: number;
  pctLento: number | null;
  costoFinancieroMensual: number;
  /** Total y lento por categoría de producto, para filtrar el evolutivo sin volver a consultar. */
  porCategoria: Record<string, { valorTotal: number; valorLento: number; /** Valor a costo con cobertura de N días o más (o sin ventas), por cada umbral elegible. */ lento: Record<number, number> }>;
}

/** Evolutivo de los meses del año hasta el mes en curso (de a 3 por vez para no castigar a Odoo) y el detalle del mes elegido. */
export async function getRotacionAnio(year: number, mesIdx: number): Promise<{ year: number; mesIdx: number; serie: PuntoRotacion[]; detalle: RotacionMes }> {
  const meses: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (m <= mesActual()) meses.push(m);
  }
  const resultados: RotacionMes[] = [];
  for (let i = 0; i < meses.length; i += 3) resultados.push(...(await Promise.all(meses.slice(i, i + 3).map(getRotacionMes))));
  const elegido = `${year}-${String(mesIdx + 1).padStart(2, '0')}`;
  const detalle = resultados.find((r) => r.mes === elegido) ?? (await getRotacionMes(elegido));
  return {
    year,
    mesIdx,
    serie: resultados.map((r) => {
      const porCategoria: PuntoRotacion['porCategoria'] = {};
      for (const p of r.productos) {
        const c = (porCategoria[p.categoria] ??= { valorTotal: 0, valorLento: 0, lento: Object.fromEntries(UMBRALES_DIAS.map((u) => [u, 0])) });
        c.valorTotal += p.valor;
        if (p.estado !== 'normal') c.valorLento += p.valor;
        for (const u of UMBRALES_DIAS) if (p.coberturaDias === null || p.coberturaDias >= u) c.lento[u]! += p.valor;
      }
      return { mes: r.mes, valorTotal: r.valorTotal, valorLento: r.valorLento, pctLento: r.pctLento, costoFinancieroMensual: r.costoFinancieroMensual, porCategoria };
    }),
    detalle,
  };
}
