import { searchReadAll } from './client';
import { getArgentinaTodayIso } from './oee';
import { addDaysIso } from '@/lib/date';
import { withTtlCache } from '@/lib/cache';

/**
 * Cumplimiento de proveedores: cada línea de orden de compra confirmada
 * (lo que el proveedor prometió: cantidad + fecha) cruzada contra los
 * movimientos de los remitos de entrada (WH/IN) que Odoo vincula a esa
 * línea (`stock.move.purchase_line_id`). Solo lectura.
 *
 * - Fecha prometida = "Fecha prevista" de la línea de la OC (`date_planned`),
 *   la misma que Odoo copia como fecha límite del remito.
 * - Fecha de recepción = fecha en que se validó el remito en Odoo (`stock.move.date`).
 * - Las devoluciones al proveedor son movimientos salientes de la misma línea:
 *   la UI las resta (neto = "Recibido" de la OC en Odoo) y las muestra aparte.
 * - Solo líneas con recepción por movimientos de stock (se excluyen servicios
 *   con recepción manual) y con fecha prometida hasta hoy.
 */

export interface RecepcionLinea {
  fecha: string;
  remito: string;
  /** En la unidad de la línea de la OC. */
  cantidad: number;
}

export interface LineaCumplimiento {
  id: number;
  ocId: number;
  oc: string;
  proveedor: string;
  producto: string;
  categoria: string;
  uom: string;
  /** Fecha de confirmación de la OC (o de la orden, si no tiene). */
  fechaPedido: string;
  fechaPrometida: string;
  prometido: number;
  /** Lo que entró por remitos (bruto; el neto se calcula restando `devuelto`). */
  recibido: number;
  /** Lo que se devolvió al proveedor desde esta línea. */
  devuelto: number;
  recepciones: RecepcionLinea[];
}

export interface CumplimientoProveedoresData {
  hoy: string;
  desde: string;
  hasta: string;
  lineas: LineaCumplimiento[];
}

interface PoLineRow extends Record<string, unknown> {
  id: number;
  order_id: [number, string];
  partner_id: [number, string] | false;
  product_id: [number, string] | false;
  product_qty: number;
  product_uom: [number, string];
  date_planned: string;
  date_order: string | false;
  date_approve: string | false;
}

interface MoveRow extends Record<string, unknown> {
  id: number;
  purchase_line_id: [number, string];
  quantity: number;
  product_uom: [number, string];
  date: string;
  picking_id: [number, string] | false;
  picking_code: string | false;
}

const AR_OFFSET_MS = -3 * 3_600_000;

/** Odoo guarda datetimes en UTC; devuelve el día calendario en Argentina. */
function diaArgentina(utc: string): string {
  return new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) + AR_OFFSET_MS).toISOString().slice(0, 10);
}

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Prefijo de la caché propia de este tab (el botón "Forzar sincronización" la descarta con `invalidateByPrefix`). */
export const CACHE_PREFIX_CUMPLIMIENTO = 'cumplimiento-proveedores:';
const CACHE_TTL_MS = 10 * 60 * 1000;

/** Resultado guardado 10 minutos por rango de fechas: cambiar filtros o recargar no vuelve a leer ~1.500 líneas y sus movimientos de Odoo. */
export function getCumplimientoProveedores(desde: string, hastaPedido?: string): Promise<CumplimientoProveedoresData> {
  const hoy = getArgentinaTodayIso();
  return withTtlCache(`${CACHE_PREFIX_CUMPLIMIENTO}v1:${desde}:${hastaPedido ?? ''}:${hoy}`, CACHE_TTL_MS, () => cargar(desde, hastaPedido));
}

async function cargar(desde: string, hastaPedido?: string): Promise<CumplimientoProveedoresData> {
  const hoy = getArgentinaTodayIso();
  // Solo líneas ya vencidas o de hoy: más adelante todavía no se pueden evaluar.
  const hasta = hastaPedido && hastaPedido < hoy ? hastaPedido : hoy;
  // Medianoche argentina = 03:00 UTC.
  const lineas = await searchReadAll<PoLineRow>({
    model: 'purchase.order.line',
    domain: [
      ['order_id.state', 'in', ['purchase', 'done']],
      ['display_type', '=', false],
      ['qty_received_method', '=', 'stock_moves'],
      ['product_qty', '>', 0],
      ['date_planned', '>=', `${desde} 03:00:00`],
      ['date_planned', '<', `${addDaysIso(hasta, 1)} 03:00:00`],
    ],
    fields: ['order_id', 'partner_id', 'product_id', 'product_qty', 'product_uom', 'date_planned', 'date_order', 'date_approve'],
    order: 'date_planned desc',
  });

  const ids = lineas.map((l) => l.id);
  const movs = (
    await Promise.all(
      chunks(ids, 1000).map((parte) =>
        searchReadAll<MoveRow>({
          model: 'stock.move',
          domain: [
            ['purchase_line_id', 'in', parte],
            ['state', '=', 'done'],
          ],
          fields: ['purchase_line_id', 'quantity', 'product_uom', 'date', 'picking_id', 'picking_code'],
          order: 'date asc',
        })
      )
    )
  ).flat();

  const productIds = [...new Set(lineas.flatMap((l) => (l.product_id ? [l.product_id[0]] : [])))];
  const uomIds = [...new Set([...lineas.map((l) => l.product_uom[0]), ...movs.map((m) => m.product_uom[0])])];

  const [productos, uoms] = await Promise.all([
    Promise.all(
      chunks(productIds, 1000).map((parte) =>
        searchReadAll<{ id: number; categ_id: [number, string] | false }>({
          model: 'product.product',
          domain: [['id', 'in', parte], ['active', 'in', [true, false]]],
          fields: ['categ_id'],
        })
      )
    ).then((r) => r.flat()),
    searchReadAll<{ id: number; factor: number }>({
      model: 'uom.uom',
      domain: [['id', 'in', uomIds], ['active', 'in', [true, false]]],
      fields: ['factor'],
    }),
  ]);

  const categoria = new Map(productos.map((p) => [p.id, p.categ_id ? p.categ_id[1] : '—']));
  const factor = new Map(uoms.map((u) => [u.id, u.factor || 1]));
  /** Odoo: cantidad_ref = cantidad / factor. */
  const convertir = (qty: number, desdeUom: number, aUom: number) =>
    desdeUom === aUom ? qty : (qty / (factor.get(desdeUom) ?? 1)) * (factor.get(aUom) ?? 1);

  const porLinea = new Map<number, MoveRow[]>();
  for (const m of movs) {
    const k = m.purchase_line_id[0];
    const arr = porLinea.get(k);
    if (arr) arr.push(m);
    else porLinea.set(k, [m]);
  }

  return {
    hoy,
    desde,
    hasta,
    lineas: lineas.map((l) => {
      const uomLinea = l.product_uom[0];
      let recibido = 0;
      let devuelto = 0;
      const recepciones: RecepcionLinea[] = [];
      for (const m of porLinea.get(l.id) ?? []) {
        const qty = convertir(m.quantity, m.product_uom[0], uomLinea);
        if (m.picking_code === 'incoming') {
          recibido += qty;
          recepciones.push({ fecha: diaArgentina(m.date), remito: m.picking_id ? m.picking_id[1] : '—', cantidad: qty });
        } else if (m.picking_code === 'outgoing') {
          devuelto += qty;
        }
      }
      return {
        id: l.id,
        ocId: l.order_id[0],
        oc: l.order_id[1],
        proveedor: l.partner_id ? l.partner_id[1] : '—',
        producto: l.product_id ? l.product_id[1] : '—',
        categoria: l.product_id ? (categoria.get(l.product_id[0]) ?? '—') : '—',
        uom: l.product_uom[1],
        fechaPedido: (() => {
          const f = l.date_approve || l.date_order;
          return f ? diaArgentina(f) : '';
        })(),
        fechaPrometida: diaArgentina(l.date_planned),
        prometido: l.product_qty,
        recibido,
        devuelto,
        recepciones,
      };
    }),
  };
}
