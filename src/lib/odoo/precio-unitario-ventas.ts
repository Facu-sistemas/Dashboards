import { searchReadAll } from './client';
import { getArgentinaTodayIso } from './oee';
import { withTtlCache } from '@/lib/cache';
import { getRegiones, parseRecargoPct } from './costo-devoluciones';
import type { OdooDomain } from './types';

/**
 * Precio unitario promedio de lo vendido (Gerencia General > Facturacion($)), por mes y categoría.
 *
 * Sale de `sale.order.line` de pedidos confirmados (`order_id.state = 'sale'`), por `order_id.date_order` — el mismo
 * criterio de Ventas. Las facturas NO sirven acá: en noviembre 2026 ninguna línea facturada trae descuento, porque el
 * descuento ("Desc." y "2° desc.") y el recargo de flete por región se cargan en el pedido. Los tres precios ya los
 * calcula Odoo en cada línea:
 *  - `price_unit`: precio de lista, sin descuento.
 *  - `price_unit_discount`: precio con los descuentos aplicados (lo que se cobra por unidad antes del recargo).
 *  - `surcharge_price_unit`: precio con descuento + recargo de flete de la región del cliente (si el cliente no tiene
 *    región/recargo, Odoo lo deja en 0: ahí se toma el precio con descuento).
 * Cada promedio está ponderado por cantidad. Devuelve SUMAS por mes (cantidad y precio × cantidad) para que el panel
 * pueda juntar meses, trimestres o el año sin promediar promedios.
 *
 * Categorías: las mismas ids que Facturación (Sillones: Lean, Tradicional, Deliveries; Colchones: id 5 y subcategorías).
 */
const SILLONES_CATEG_IDS = [3, 2, 16];
const COLCHONES_CATEG_ID = 5;

export interface SumasPrecio {
  /** Unidades vendidas por mes (Ene..Dic). */
  cant: number[];
  /** Σ precio de lista × cantidad. */
  lista: number[];
  /** Σ precio con descuento × cantidad. */
  conDescuento: number[];
  /** Σ precio con descuento y recargo de flete × cantidad. */
  conRecargo: number[];
}

/** Lo que compró un cliente en un mes de una categoría (sumas, para poder juntar meses en el panel). */
export interface ClienteMes {
  mes: number; // 0-11
  clienteId: number;
  cliente: string;
  /** Región del cliente en Odoo (ej. "CORDOBA - 5%"); null si no tiene. */
  region: string | null;
  /** % de recargo (flete) de la región; null si la región no lo trae. */
  recargoPct: number | null;
  cant: number;
  lista: number;
  conDescuento: number;
  conRecargo: number;
  pedidos: string[];
}

export interface PrecioUnitarioVentasResult {
  year: number;
  mesesConDatos: number;
  sillones: SumasPrecio;
  colchones: SumasPrecio;
  /** $ de recargo (flete por región) incluidos en los pedidos confirmados de cada mes, de TODAS las categorías: Σ (precio con recargo − precio con descuento) × cantidad. */
  recargoPesos: number[];
  /** Detalle por cliente y mes de cada categoría, para ver quién compró y con qué recargo. */
  detalle: { sillones: ClienteMes[]; colchones: ClienteMes[] };
}

type Line = { order_id: [number, string]; product_uom_qty: number; price_unit: number; price_unit_discount: number; surcharge_price_unit: number };

async function sumasPorMes(domain: OdooDomain, start: string, endExclusive: string, months: string[]): Promise<{ sumas: SumasPrecio; detalle: ClienteMes[] }> {
  const vacio = (): number[] => months.map(() => 0);
  const out: SumasPrecio = { cant: vacio(), lista: vacio(), conDescuento: vacio(), conRecargo: vacio() };
  const lines = await searchReadAll<Line>({
    model: 'sale.order.line',
    domain: [['order_id.state', '=', 'sale'], ...domain, ['order_id.date_order', '>=', start], ['order_id.date_order', '<', endExclusive]],
    fields: ['order_id', 'product_uom_qty', 'price_unit', 'price_unit_discount', 'surcharge_price_unit'],
  });
  if (lines.length === 0) return { sumas: out, detalle: [] };

  const orderIds = [...new Set(lines.map((l) => l.order_id[0]))];
  const orders = await searchReadAll<{ id: number; date_order: string; partner_id: [number, string] | false }>({ model: 'sale.order', domain: [['id', 'in', orderIds]], fields: ['date_order', 'partner_id'] });
  const dateByOrder = new Map(orders.map((o) => [o.id, o.date_order]));
  const partnerByOrder = new Map(orders.map((o) => [o.id, o.partner_id]));
  const regiones = await getRegiones(orders.flatMap((o) => (o.partner_id ? [o.partner_id[0]] : [])));
  const porCliente = new Map<string, ClienteMes>();

  for (const l of lines) {
    const fecha = dateByOrder.get(l.order_id[0]);
    if (!fecha || l.product_uom_qty <= 0 || l.price_unit <= 0) continue; // sin cantidad o regalado: no entra al promedio
    const i = months.indexOf(fecha.slice(0, 7));
    if (i < 0) continue;
    const conDesc = l.price_unit_discount > 0 ? l.price_unit_discount : l.price_unit;
    const conRec = l.surcharge_price_unit > 0 ? l.surcharge_price_unit : conDesc;
    out.cant[i]! += l.product_uom_qty;
    out.lista[i]! += l.price_unit * l.product_uom_qty;
    out.conDescuento[i]! += conDesc * l.product_uom_qty;
    out.conRecargo[i]! += conRec * l.product_uom_qty;

    const partner = partnerByOrder.get(l.order_id[0]);
    const clienteId = partner ? partner[0] : 0;
    const clave = `${i}|${clienteId}`;
    let c = porCliente.get(clave);
    if (!c) {
      const region = regiones.get(clienteId) ?? null;
      c = { mes: i, clienteId, cliente: partner ? partner[1] : 'Sin cliente', region, recargoPct: parseRecargoPct(region ?? undefined), cant: 0, lista: 0, conDescuento: 0, conRecargo: 0, pedidos: [] };
      porCliente.set(clave, c);
    }
    c.cant += l.product_uom_qty;
    c.lista += l.price_unit * l.product_uom_qty;
    c.conDescuento += conDesc * l.product_uom_qty;
    c.conRecargo += conRec * l.product_uom_qty;
    if (!c.pedidos.includes(l.order_id[1])) c.pedidos.push(l.order_id[1]);
  }
  return { sumas: out, detalle: [...porCliente.values()] };
}

type LineaRecargo = { order_id: [number, string]; product_uom_qty: number; price_unit: number; price_unit_discount: number; surcharge_price_unit: number };

/** $ de recargo por mes de todas las líneas de pedidos confirmados (sin filtrar categoría). */
async function recargoMensual(start: string, endExclusive: string, months: string[]): Promise<number[]> {
  const out = months.map(() => 0);
  const lines = await searchReadAll<LineaRecargo>({
    model: 'sale.order.line',
    domain: [['order_id.state', '=', 'sale'], ['order_id.date_order', '>=', start], ['order_id.date_order', '<', endExclusive]],
    fields: ['order_id', 'product_uom_qty', 'price_unit', 'price_unit_discount', 'surcharge_price_unit'],
  });
  if (lines.length === 0) return out;
  const orderIds = [...new Set(lines.map((l) => l.order_id[0]))];
  const orders = await searchReadAll<{ id: number; date_order: string }>({ model: 'sale.order', domain: [['id', 'in', orderIds]], fields: ['date_order'] });
  const dateByOrder = new Map(orders.map((o) => [o.id, o.date_order]));
  for (const l of lines) {
    const fecha = dateByOrder.get(l.order_id[0]);
    if (!fecha || l.product_uom_qty <= 0 || l.price_unit <= 0) continue;
    const i = months.indexOf(fecha.slice(0, 7));
    if (i < 0) continue;
    const conDesc = l.price_unit_discount > 0 ? l.price_unit_discount : l.price_unit;
    out[i]! += Math.max(0, (l.surcharge_price_unit > 0 ? l.surcharge_price_unit : conDesc) - conDesc) * l.product_uom_qty;
  }
  return out;
}

/** @param yearParam año a mostrar; por defecto el año en curso. */
/** Prefijo de la caché de este cálculo (el botón "Forzar sincronización" la descarta). */
export const CACHE_PREFIX_PRECIO_UNITARIO = 'precio-unitario-ventas:';

/** Se guarda 10 minutos en memoria por año (y por día): leer pedidos y facturas del año tarda varios segundos. */
export async function getPrecioUnitarioVentas(yearParam?: number): Promise<PrecioUnitarioVentasResult> {
  const hoy = getArgentinaTodayIso();
  const year = yearParam ?? Number(hoy.slice(0, 4));
  return withTtlCache(`${CACHE_PREFIX_PRECIO_UNITARIO}v1:${year}:${hoy}`, 10 * 60 * 1000, () => calcularPrecioUnitarioVentas(year));
}

async function calcularPrecioUnitarioVentas(yearParam: number): Promise<PrecioUnitarioVentasResult> {
  const today = getArgentinaTodayIso();
  const currentYear = Number(today.slice(0, 4));
  const year = yearParam ?? currentYear;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const start = `${year}-01-01`;
  const endExclusive = `${year + 1}-01-01`;
  const [sillones, colchones, recargoPesos] = await Promise.all([
    sumasPorMes([['product_id.categ_id', 'in', SILLONES_CATEG_IDS]], start, endExclusive, months),
    sumasPorMes([['product_id.categ_id', 'child_of', COLCHONES_CATEG_ID]], start, endExclusive, months),
    recargoMensual(start, endExclusive, months),
  ]);
  return {
    year,
    mesesConDatos: year === currentYear ? Number(today.slice(5, 7)) : 12,
    sillones: sillones.sumas,
    colchones: colchones.sumas,
    recargoPesos,
    detalle: { sillones: sillones.detalle, colchones: colchones.detalle },
  };
}
