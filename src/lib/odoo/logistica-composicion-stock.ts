import { readGroup, searchReadAll, searchReadPorLotes } from './client';
import type { OdooDomain } from './types';
import { conCachePersistente } from '@/lib/cache-persistente';
import { addDaysIso } from '@/lib/date';
import { COLCHONES_CATEG_IDS, LIVING_CATEG_IDS, getArgentinaTodayIso } from './oee';
import { familiasDeCategorias } from './logistica-rotacion-politica';
import { BLOCK_ESPUMA_CATEG_ID, FICHAS_EXCLUIDAS, getUbicacionesAptas } from './logistica-demora-despacho';
import { getKanbanData } from './kanban';
import { diferenciaDias, reconstruirCola, type Llegada, type Salida } from '@/lib/demora-logistica';
import { iniciosPendientes, type InicioUnidades, type ProductoCorte } from '@/lib/composicion-stock';

/**
 * LOG 04 · Composición del stock (Logística > Composición del stock y Tablero central). Solo lectura.
 *
 * Foto del stock físico de producto terminado (Colchones incluye bases, Sillones y Reventa) a una fecha de corte, valorizado a costo:
 *  - Stock y costo al corte = suma de las capas de valoración (stock.valuation.layer) creadas hasta el fin del día de corte; el costo es el
 *    histórico de esas capas, no el actual. Un producto con stock y sin valor positivo queda "sin costo confiable" (no se convierte en $0).
 *  - Demanda pendiente al corte = movimientos de salida a cliente creados hasta el corte que seguían abiertos o se hicieron después. La fecha
 *    de la demanda es la confirmación del pedido de la línea de venta del movimiento. Es una reconstrucción: las entregas parciales
 *    posteriores al corte generan el remanente después del corte y no se ven.
 *  - Espera de lo que tiene pedido (No Kanban): misma fecha de inicio de LOG 05 (la mayor entre la demanda y la disponibilidad de la unidad en
 *    el depósito apto, cola FIFO por variante), medida hasta el corte en vez de hasta el despacho.
 *  - Ritmo de salida = despachos hechos a cliente en los 90 días terminados al corte ÷ días en que la variante ya había ingresado al depósito
 *    apto (primer ingreso registrado, tope 90). No son ventas confirmadas ni descuenta días sin stock. Con él se separa la reventa por cobertura.
 *  - Política: Kanban = colchón sin la ruta MTO de hoy (no hay historial de política); Sillones y Reventa son No Kanban. Máximo vigente = nivel
 *    del Kanban de hoy: no está aprobado y puede estar sobredimensionado, por eso la pantalla lo muestra como opcional.
 * No hay bloqueos comerciales ni de calidad verificables: lo que tiene pedido es un techo potencialmente despachable.
 */

const REVENTA_CATEG_ID = 11;
const PF_CATEG_IDS = [...COLCHONES_CATEG_IDS, ...LIVING_CATEG_IDS, REVENTA_CATEG_ID];
const CUSTOMERS = 'Partners/Customers';
const MAX_VALUE = 1e12;
const ARG_UTC_OFFSET_H = 3;
const CHUNK = 400;
const HISTORIA_DIAS = 365;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

const utcInicioDia = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;
const fechaArgentina = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);

export interface ProductoComposicion extends Omit<ProductoCorte, 'maximo'> {
  /** Máximo vigente del Kanban de hoy (no aprobado). Null = el producto no está en el tablero Kanban. */
  maximoVigente: number | null;
  /** Unidades que quedaron en la bolsa de "sin costo confiable" (valor null). */
  costoOrigen: 'capas de valoración' | 'sin costo confiable';
}

export interface ComposicionStock {
  corte: string;
  hoy: boolean;
  /** Cuándo se calculó (ISO). */
  generado: string;
  productos: ProductoComposicion[];
  /** Unidades de stock de todos los productos del universo al corte (control contra el inventario). */
  unidadesTotales: number;
  /** Productos con demanda pendiente No Kanban para los que no se pudo reconstruir la espera. */
  sinReconstruccion: number;
}

interface GrupoCapa extends Record<string, unknown> {
  product_id: [number, string] | false;
  quantity: number;
  value: number;
}
interface GrupoMov extends Record<string, unknown> {
  product_id: [number, string] | false;
  quantity: number;
  product_uom_qty: number;
}

export function getComposicionStock(corte: string): Promise<ComposicionStock> {
  const hoy = getArgentinaTodayIso();
  const c = corte > hoy ? hoy : corte;
  return conCachePersistente(`comp2-${c}`, c.slice(0, 7), c >= hoy ? TTL_ABIERTO_MS : TTL_CERRADO_MS, () => calcular(c, hoy));
}

async function calcular(corte: string, hoy: string): Promise<ComposicionStock> {
  const corteExcl = addDaysIso(corte, 1);
  const cortaUtc = utcInicioDia(corteExcl);
  const inicioVentana = addDaysIso(corteExcl, -HISTORIA_DIAS);

  const capas = (await readGroup({
    model: 'stock.valuation.layer',
    domain: [['product_id.categ_id', 'child_of', PF_CATEG_IDS], ['create_date', '<', cortaUtc], ['value', '<', MAX_VALUE], ['value', '>', -MAX_VALUE]],
    fields: ['quantity', 'value'],
    groupBy: ['product_id'],
    lazy: false,
  })) as unknown as GrupoCapa[];
  const conStock = capas.filter((g) => g.product_id && (Number(g.quantity) || 0) > 0.0001);
  const pidsAll = conStock.map((g) => (g.product_id as [number, string])[0]);

  // Ficha, familia y política.
  const rutas = await searchReadAll<{ id: number; name: string } & Record<string, unknown>>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } });
  const rutasMto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  const fichas = await searchReadPorLotes<{ id: number; display_name: string; categ_id: [number, string] | false; route_ids: number[] } & Record<string, unknown>>(
    { model: 'product.product', fields: ['display_name', 'categ_id', 'route_ids'], context: { active_test: false } },
    'id',
    pidsAll,
    CHUNK
  );
  const categIds = [...new Set(fichas.flatMap((r) => (r.categ_id ? [r.categ_id[0]] : [])))];
  const familias = await familiasDeCategorias(categIds);
  const bloques = new Set<number>();
  if (categIds.length) {
    const cats = await searchReadAll<{ id: number; parent_path: string } & Record<string, unknown>>({ model: 'product.category', domain: [['id', 'in', categIds]], fields: ['parent_path'] });
    for (const x of cats) if (String(x.parent_path ?? '').split('/').includes(String(BLOCK_ESPUMA_CATEG_ID))) bloques.add(x.id);
  }
  const capaDe = new Map(conStock.map((g) => [(g.product_id as [number, string])[0], g]));
  const base = new Map<number, ProductoComposicion>();
  for (const r of fichas) {
    const fam = r.categ_id ? familias.get(r.categ_id[0]) : undefined;
    if (!r.categ_id || !fam || fam === 'otros' || bloques.has(r.categ_id[0]) || FICHAS_EXCLUIDAS.test(r.display_name)) continue;
    const g = capaDe.get(r.id)!;
    const valor = Number(g.value) || 0;
    base.set(r.id, {
      id: r.id,
      nombre: r.display_name,
      categoria: r.categ_id[1].replace(/^All\s*\/\s*/i, '').trim(),
      familia: fam,
      kanban: fam === 'colchones' && !r.route_ids.some((x) => rutasMto.has(x)),
      stock: Number(g.quantity) || 0,
      valor: valor > 0 ? valor : null,
      pendiente: 0,
      despachado90: 0,
      diasObservados: null,
      inicios: null,
      maximoVigente: null,
      costoOrigen: valor > 0 ? 'capas de valoración' : 'sin costo confiable',
    });
  }
  const pids = [...base.keys()];
  const nk = pids.filter((id) => !base.get(id)!.kanban);

  // Demanda pendiente al corte (movimientos de salida a cliente abiertos al corte) con la fecha de confirmación del pedido.
  const dominioPend: OdooDomain = [
    ['picking_id.picking_type_code', '=', 'outgoing'],
    ['location_dest_id.complete_name', '=', CUSTOMERS],
    ['create_date', '<', cortaUtc],
    '|',
    ['state', 'not in', ['done', 'cancel', 'draft']],
    '&',
    ['state', '=', 'done'],
    ['date', '>=', cortaUtc],
  ];
  const pendMovs = await searchReadPorLotes<{ id: number; product_id: [number, string]; product_uom_qty: number; create_date: string; sale_line_id: [number, string] | false } & Record<string, unknown>>(
    { model: 'stock.move', domain: dominioPend, fields: ['product_id', 'product_uom_qty', 'create_date', 'sale_line_id'] },
    'product_id',
    nk,
    CHUNK
  );
  const lineaIds = [...new Set(pendMovs.flatMap((m) => (m.sale_line_id ? [m.sale_line_id[0]] : [])))];
  const lineas = await searchReadPorLotes<{ id: number; order_id: [number, string] } & Record<string, unknown>>({ model: 'sale.order.line', fields: ['order_id'], context: { active_test: false } }, 'id', lineaIds, CHUNK);
  const ordenDeLinea = new Map(lineas.map((l) => [l.id, l.order_id[0]]));
  const ordenes = await searchReadPorLotes<{ id: number; date_order: string | false } & Record<string, unknown>>({ model: 'sale.order', fields: ['date_order'], context: { active_test: false } }, 'id', [...new Set(lineas.map((l) => l.order_id[0]))], CHUNK);
  const fechaOrden = new Map(ordenes.map((o) => [o.id, o.date_order ? fechaArgentina(o.date_order) : null]));
  const demandas = new Map<number, Llegada[]>();
  for (const m of pendMovs) {
    const pid = m.product_id[0];
    const p = base.get(pid);
    if (!p || !(m.product_uom_qty > 0)) continue;
    p.pendiente += m.product_uom_qty;
    const fecha = (m.sale_line_id ? fechaOrden.get(ordenDeLinea.get(m.sale_line_id[0]) ?? -1) : null) ?? fechaArgentina(m.create_date);
    const l = demandas.get(pid) ?? [];
    l.push({ fecha, cantidad: m.product_uom_qty });
    demandas.set(pid, l);
  }

  // Despachos a cliente de los 90 días terminados al corte (subconjunto "sin despacho" y ritmo de salida), sin devoluciones de compra.
  const desde90 = addDaysIso(corteExcl, -90);
  const aptas = await getUbicacionesAptas();
  const [desp90, primeros] = (await Promise.all([readGroup({
    model: 'stock.move',
    domain: [['state', '=', 'done'], ['location_dest_id.complete_name', '=', CUSTOMERS], ['picking_id.picking_type_code', '=', 'outgoing'], ['date', '>=', utcInicioDia(desde90)], ['date', '<', cortaUtc], ['product_id', 'in', pids], '|', ['picking_id.origin', 'not ilike', 'Devolución'], ['sale_line_id', '!=', false]],
    fields: ['quantity'],
    groupBy: ['product_id'],
    lazy: false,
  }),
  // Primer ingreso de cada variante al depósito apto: desde cuándo pudo venderse.
  readGroup({
    model: 'stock.move',
    domain: [['state', '=', 'done'], ['location_dest_id', 'in', aptas], ['location_id', 'not in', aptas], ['date', '<', cortaUtc], ['product_id', 'in', pids]],
    fields: ['date:min'],
    groupBy: ['product_id'],
    lazy: false,
  })])) as unknown as [GrupoMov[], { product_id: [number, string] | false; date: string | false }[]];
  for (const g of primeros) {
    const p = g.product_id ? base.get(g.product_id[0]) : undefined;
    if (p && g.date) p.diasObservados = Math.min(90, Math.max(1, diferenciaDias(fechaArgentina(g.date), corte) + 1));
  }
  for (const g of desp90) if (g.product_id) {
    const p = base.get(g.product_id[0]);
    if (p) p.despachado90 = Number(g.quantity) || 0;
  }

  // Espera de lo que tiene pedido: cola de disponibilidad por variante hasta el corte.
  const conDemanda = nk.filter((id) => base.get(id)!.pendiente > 0);
  let sinReconstruccion = 0;
  if (conDemanda.length) {
    const dom: OdooDomain = [['state', '=', 'done'], ['date', '>=', utcInicioDia(inicioVentana)], ['date', '<', cortaUtc]];
    const [lleg, sal] = await Promise.all([
      searchReadPorLotes<{ product_id: [number, string]; quantity: number; date: string } & Record<string, unknown>>(
        { model: 'stock.move', domain: [...dom, ['location_dest_id', 'in', aptas], ['location_id', 'not in', aptas]], fields: ['product_id', 'quantity', 'date'] },
        'product_id',
        conDemanda,
        CHUNK
      ),
      searchReadPorLotes<{ id: number; product_id: [number, string]; quantity: number; date: string } & Record<string, unknown>>(
        { model: 'stock.move', domain: [...dom, ['location_id', 'in', aptas], ['location_dest_id', 'not in', aptas]], fields: ['product_id', 'quantity', 'date'] },
        'product_id',
        conDemanda,
        CHUNK
      ),
    ]);
    const llegPor = new Map<number, Llegada[]>();
    const salPor = new Map<number, Salida[]>();
    for (const m of lleg) if (m.quantity > 0) llegPor.set(m.product_id[0], [...(llegPor.get(m.product_id[0]) ?? []), { fecha: fechaArgentina(m.date), t: m.date, cantidad: m.quantity }]);
    for (const m of sal) if (m.quantity > 0) salPor.set(m.product_id[0], [...(salPor.get(m.product_id[0]) ?? []), { id: m.id, fecha: fechaArgentina(m.date), t: m.date, cantidad: m.quantity, aCliente: false, demanda: null }]);
    for (const pid of conDemanda) {
      const p = base.get(pid)!;
      const llegadas = llegPor.get(pid) ?? [];
      const salidas = salPor.get(pid) ?? [];
      const totalLleg = llegadas.reduce((a, x) => a + x.cantidad, 0);
      const totalSal = salidas.reduce((a, x) => a + x.cantidad, 0);
      const stockInicial = p.stock + totalSal - totalLleg;
      if (stockInicial < -1e-9) {
        sinReconstruccion++;
        continue;
      }
      const { restante } = reconstruirCola({ stockInicial: Math.max(0, stockInicial), inicioHistoria: inicioVentana, llegadas, salidas });
      const inicios: InicioUnidades[] = iniciosPendientes(restante, demandas.get(pid) ?? [], corte);
      p.inicios = inicios;
    }
  }

  // Máximo vigente del Kanban de hoy (no aprobado).
  const kanban = await getKanbanData().catch(() => null);
  for (const kp of kanban?.productos ?? []) {
    const p = base.get(kp.id);
    if (p) p.maximoVigente = kp.nivelMaximo;
  }

  return {
    corte,
    hoy: corte >= hoy,
    generado: new Date().toISOString(),
    productos: [...base.values()].sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0)),
    unidadesTotales: [...base.values()].reduce((a, p) => a + p.stock, 0),
    sinReconstruccion,
  };
}
