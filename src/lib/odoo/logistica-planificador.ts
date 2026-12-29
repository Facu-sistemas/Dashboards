import { searchReadAll, searchReadPorLotes } from './client';
import { withTtlCache } from '@/lib/cache';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { getBusinessDayChecker } from './business-calendar';
import { getUbicacionesAptas } from './logistica-demora-despacho';
import { KM_TOPE_BANDA, tarifaVigente, type Tarifa } from './logistica-costos';
import { fechaIso, GID_PLANILLA, leerPestanaPlanilla } from './logistica-planilla';
import { numeroAR } from './rentabilidad/planilla-google';
import type { DatosPlan, LineaPlan, OpPlan } from '@/lib/planificador-cargas';

/**
 * Foto de Odoo y de la planilla REGISTRO DE CARGAS para el Planificador de cargas. Todo solo lectura: no toca pedidos, reservas, OP ni remitos.
 *
 * Demanda = movimientos abiertos hacia Partners/Customers, agrupados por línea de venta y con tope en lo pedido − entregado. Los traslados
 * internos (WH/PICK) no se cuentan: duplicarían el volumen. Los remitos que ya figuran en una carga del Registro y siguen abiertos en Odoo se
 * consideran cargados: su mercadería se descuenta del stock y no se vuelve a proponer.
 */

const CUSTOMERS = 'Partners/Customers';
const TTL_MS = 60_000;
const CHUNK = 400;
/** Producto terminado que viaja en el camión. PI, Materia Prima, Servicio y Scrap quedan afuera y a la vista. */
const CATEGORIAS = ['Colchones', 'Sillon', 'Reventa'];
const DIAS_FUTUROS = 3;
/** Feriados nacionales de fecha fija: el calendario de Odoo a veces no tiene cargado el año siguiente. */
const FERIADO_FIJO = /-(01-01|03-24|04-02|05-01|05-25|06-20|07-09|12-08|12-25)$/;
/** Provincias que solo se atienden por las zonas SUR: otra región ahí es un dato a revisar. */
const SOLO_SUR = /tierra del fuego|santa cruz|chubut/i;

export type MotivoExclusion = 'por-aprobar' | 'en-carga' | 'sin-volumen' | 'fuera-de-alcance' | 'sin-region' | 'zona-a-revisar' | 'sin-saldo';
export interface LineaExcluida {
  motivo: MotivoExclusion;
  pedido: string;
  remito: string;
  cliente: string;
  ciudad: string;
  region: string;
  producto: string;
  categoria: string;
  cantidad: number;
  m3: number;
  /** Carga del Registro, si ya está en una. */
  carga?: string;
}
export interface Vehiculo {
  patente: string;
  proveedor: string;
  capacidad: number | null;
  /** $/km vigente hoy; null = sin tarifa. */
  tarifa: number | null;
  /** Desde cuándo rige esa tarifa. */
  tarifaDesde: string | null;
}
export interface PlanificadorData extends DatosPlan {
  generado: string;
  excluidas: LineaExcluida[];
  vehiculos: Vehiculo[];
  /** Km promedio de las cargas registradas de cada zona en los últimos 180 días. */
  kmZona: Record<string, { km: number; cargas: number }>;
  /** Cargas del Registro con fecha de hoy. */
  cargasHoy: number;
  hoyHabil: boolean;
}

interface Move extends Record<string, unknown> { product_id: [number, string]; product_uom_qty: number; picking_id: [number, string]; sale_line_id: [number, string] | false; partner_id: [number, string] | false }
interface Linea extends Record<string, unknown> { id: number; order_id: [number, string]; product_id: [number, string]; product_uom_qty: number; qty_delivered: number; qty_invoiced: number; price_unit_discount: number; surcharge_price: number; order_partner_id: [number, string] }
interface Orden extends Record<string, unknown> { id: number; name: string; date_order: string; commitment_date: string | false; partner_shipping_id: [number, string] }
interface Partner extends Record<string, unknown> { id: number; display_name: string; city: string | false; state_id: [number, string] | false; region_id: [number, string] | false }
interface Producto extends Record<string, unknown> { id: number; display_name: string; volume: number; categ_id: [number, string] }

const CAMPOS_LINEA = ['order_id', 'product_id', 'product_uom_qty', 'qty_delivered', 'qty_invoiced', 'price_unit_discount', 'surcharge_price', 'order_partner_id'];
const unicos = (a: number[]) => [...new Set(a)];
/** "COSTA BS AS" (Odoo) y "COSTA BSAS" (planilla) son la misma zona. */
export const claveZona = (z: string) => z.toUpperCase().replace(/\s+/g, '');
const zonaDe = (region: string) => region.replace(/\s*-\s*[\d.,]+\s*%\s*$/, '').trim();
const bandaDe = (region: string): number | null => {
  const pct = /-\s*([\d.,]+)\s*%/.exec(region)?.[1]?.replace(',', '.');
  return pct === undefined ? null : (KM_TOPE_BANDA[String(Number(pct))] ?? null);
};

export const getPlanificador = (): Promise<PlanificadorData> => withTtlCache('logistica:planificador', TTL_MS, calcular);

async function calcular(): Promise<PlanificadorData> {
  const hoy = getArgentinaTodayIso();
  const [moves, porAprobar, aptas, habilOdoo, cargasRows, pedidosRows, camionesRows, proveedorRows] = await Promise.all([
    searchReadAll<Move>({
      model: 'stock.move',
      domain: [['location_dest_id.complete_name', '=', CUSTOMERS], ['picking_id.picking_type_code', '=', 'outgoing'], ['state', 'not in', ['draft', 'done', 'cancel']]],
      fields: ['product_id', 'product_uom_qty', 'picking_id', 'sale_line_id', 'partner_id'],
      order: 'id asc',
    }),
    searchReadAll<Linea>({ model: 'sale.order.line', domain: [['order_id.state', '=', 'pending_approval'], ['display_type', '=', false]], fields: CAMPOS_LINEA }),
    getUbicacionesAptas(),
    getBusinessDayChecker(),
    leerPestanaPlanilla(GID_PLANILLA.cargas),
    leerPestanaPlanilla(GID_PLANILLA.pedidos),
    leerPestanaPlanilla(GID_PLANILLA.camiones),
    leerPestanaPlanilla(GID_PLANILLA.proveedor),
  ]);

  const esHabil = (iso: string) => habilOdoo(iso) && !FERIADO_FIJO.test(iso);
  const dias = [hoy];
  for (let d = addDaysIso(hoy, 1), i = 0; dias.length <= DIAS_FUTUROS && i < 30; d = addDaysIso(d, 1), i++) if (esHabil(d)) dias.push(d);

  const ventas = await searchReadPorLotes<Linea>({ model: 'sale.order.line', fields: CAMPOS_LINEA }, 'id', unicos(moves.flatMap((m) => (m.sale_line_id ? [m.sale_line_id[0]] : []))), CHUNK);
  const pids = unicos([...moves.map((m) => m.product_id[0]), ...porAprobar.flatMap((l) => (l.product_id ? [l.product_id[0]] : []))]);
  const [ordenes, productos, quants, ops] = await Promise.all([
    searchReadPorLotes<Orden>({ model: 'sale.order', fields: ['name', 'date_order', 'commitment_date', 'partner_shipping_id'] }, 'id', unicos([...ventas, ...porAprobar].map((l) => l.order_id[0])), CHUNK),
    searchReadPorLotes<Producto>({ model: 'product.product', fields: ['display_name', 'volume', 'categ_id'], context: { active_test: false } }, 'id', pids, CHUNK),
    searchReadPorLotes<{ product_id: [number, string]; quantity: number } & Record<string, unknown>>({ model: 'stock.quant', domain: [['location_id', 'in', aptas]], fields: ['product_id', 'quantity'] }, 'product_id', pids, CHUNK),
    searchReadPorLotes<{ name: string; product_id: [number, string]; product_qty: number; qty_produced: number; planning_date: string | false; reservation_state: string | false } & Record<string, unknown>>(
      { model: 'mrp.production', domain: [['state', 'in', ['confirmed', 'progress', 'to_close']], ['location_dest_id', 'in', aptas]], fields: ['name', 'product_id', 'product_qty', 'qty_produced', 'planning_date', 'reservation_state'] },
      'product_id', pids, CHUNK
    ),
  ]);
  const partners = await searchReadPorLotes<Partner>(
    { model: 'res.partner', fields: ['display_name', 'city', 'state_id', 'region_id'], context: { active_test: false } },
    'id', unicos([...ordenes.map((o) => o.partner_shipping_id[0]), ...moves.flatMap((m) => (m.partner_id ? [m.partner_id[0]] : []))]), CHUNK
  );
  const ventaDe = new Map(ventas.map((l) => [l.id, l]));
  const ordenDe = new Map(ordenes.map((o) => [o.id, o]));
  const prodDe = new Map(productos.map((p) => [p.id, p]));
  const partnerDe = new Map(partners.map((p) => [p.id, p]));

  const stock: Record<number, number> = {};
  for (const q of quants) stock[q.product_id[0]] = (stock[q.product_id[0]] ?? 0) + q.quantity;

  const cargaDeRemito = new Map(pedidosRows.filter((p) => p['Remito'] && p['ID Carga']).map((p) => [p['Remito']!, p['ID Carga']!]));

  // Movimientos → líneas de venta: una línea puede tener varios remitos o movimientos y cuenta una sola vez.
  const grupos = new Map<string, { venta: Linea | undefined; prod: number; partner: number; demanda: number; remitos: Set<string>; carga?: string }>();
  for (const m of moves) {
    const carga = cargaDeRemito.get(m.picking_id[1]);
    const venta = m.sale_line_id ? ventaDe.get(m.sale_line_id[0]) : undefined;
    const partner = (m.partner_id || (venta ? ordenDe.get(venta.order_id[0])?.partner_shipping_id : undefined) || [0])[0];
    const clave = `${venta?.id ?? `m${m.picking_id[0]}`}|${m.product_id[0]}|${carga ?? ''}`;
    const g = grupos.get(clave) ?? { venta, prod: m.product_id[0], partner, demanda: 0, remitos: new Set<string>(), carga };
    g.demanda += m.product_uom_qty;
    g.remitos.add(m.picking_id[1]);
    grupos.set(clave, g);
  }

  const lineas: LineaPlan[] = [];
  const excluidas: LineaExcluida[] = [];
  /** Lo que ya tomó una línea en una carga registrada baja el saldo de su otra parte. */
  const tomado = new Map<number, number>();
  for (const g of [...grupos.values()].sort((a, b) => Number(!!b.carga) - Number(!!a.carga))) {
    const prod = prodDe.get(g.prod);
    const partner = partnerDe.get(g.partner);
    const orden = g.venta ? ordenDe.get(g.venta.order_id[0]) : undefined;
    const categoria = prod?.categ_id[1] ?? '';
    const region = partner?.region_id ? partner.region_id[1] : '';
    const vol = prod?.volume ?? 0;
    const saldo = g.venta ? Math.max(0, g.venta.product_uom_qty - g.venta.qty_delivered - (tomado.get(g.venta.id) ?? 0)) : 0;
    const q = Math.min(g.demanda, saldo);
    if (g.venta) tomado.set(g.venta.id, (tomado.get(g.venta.id) ?? 0) + q);
    const alcance = CATEGORIAS.includes(categoria.split('/')[0]!.trim());
    const motivo: MotivoExclusion | null = !alcance ? 'fuera-de-alcance' : g.carga ? 'en-carga' : q <= 0 ? 'sin-saldo' : vol <= 0 ? 'sin-volumen' : !region || region === 'PROVEEDOR' ? 'sin-region' : partner?.state_id && SOLO_SUR.test(partner.state_id[1]) && !region.startsWith('SUR') ? 'zona-a-revisar' : null;
    const comun = { cliente: partner?.display_name ?? '—', ciudad: partner?.city || '', region, producto: prod?.display_name ?? '—', categoria };
    if (motivo) {
      const cantidad = motivo === 'sin-saldo' || !g.venta ? g.demanda : q;
      excluidas.push({ motivo, pedido: orden?.name ?? '—', remito: [...g.remitos].join(', '), ...comun, cantidad, m3: cantidad * vol, carga: g.carga });
      if (motivo === 'en-carga') stock[g.prod] = Math.max(0, (stock[g.prod] ?? 0) - q);
      continue;
    }
    const l = g.venta!;
    lineas.push({
      id: l.id,
      pedido: orden?.name ?? l.order_id[1],
      remitos: [...g.remitos],
      clienteId: g.partner,
      ...comun,
      zona: zonaDe(region),
      kmBanda: bandaDe(region),
      productoId: g.prod,
      fecha: orden?.date_order ?? '',
      pactada: orden?.commitment_date ? orden.commitment_date.slice(0, 10) : null,
      pendiente: q,
      vol,
      precio: l.price_unit_discount > 0 ? l.price_unit_discount : null,
      recargo: l.surcharge_price || 0,
      prefacturado: Math.max(0, l.qty_invoiced - l.qty_delivered),
    });
  }
  for (const l of porAprobar) {
    const prod = l.product_id ? prodDe.get(l.product_id[0]) : undefined;
    const q = l.product_uom_qty - l.qty_delivered;
    if (!prod || q <= 0 || !CATEGORIAS.includes(prod.categ_id[1].split('/')[0]!.trim())) continue;
    const partner = partnerDe.get(ordenDe.get(l.order_id[0])?.partner_shipping_id[0] ?? 0);
    excluidas.push({ motivo: 'por-aprobar', pedido: l.order_id[1], remito: '', cliente: partner?.display_name ?? '—', ciudad: partner?.city || '', region: partner?.region_id ? partner.region_id[1] : '', producto: prod.display_name, categoria: prod.categ_id[1], cantidad: q, m3: q * prod.volume });
  }

  const demandados = new Set(lineas.map((l) => l.productoId));
  const opsPlan: OpPlan[] = ops
    .filter((o) => demandados.has(o.product_id[0]) && o.product_qty > o.qty_produced)
    .map((o) => ({ nombre: o.name, productoId: o.product_id[0], producto: o.product_id[1], cantidad: o.product_qty - o.qty_produced, fecha: o.planning_date && o.planning_date < '2100-01-01' ? o.planning_date.slice(0, 10) : null, componentes: o.reservation_state === 'assigned' }));

  const tarifas: Tarifa[] = proveedorRows
    .map((p) => ({ proveedor: p['Proveedor'] ?? '', desde: fechaIso(p['VigenciaDesde']) ?? '', hasta: fechaIso(p['VigenciaHasta']), costo: numeroAR(p['Costo x KM']) ?? 0 }))
    .filter((t) => t.proveedor && t.desde);
  const desdeDe = (proveedor: string, costo: number | null) => tarifas.filter((t) => t.proveedor === proveedor && t.costo === costo && t.desde <= hoy && (!t.hasta || t.hasta >= hoy)).map((t) => t.desde).sort().at(-1) ?? null;
  const vehiculos: Vehiculo[] = camionesRows
    .filter((c) => c['Patente'])
    .map((c) => ({ patente: c['Patente']!, proveedor: c['Proveedor'] ?? '', capacidad: numeroAR(c['Capacidad Max.']) || null, tarifa: tarifaVigente(tarifas, c['Proveedor'] || null, hoy) || null, tarifaDesde: null as string | null }))
    .map((v) => ({ ...v, tarifaDesde: desdeDe(v.proveedor, v.tarifa) }))
    .sort((a, b) => a.proveedor.localeCompare(b.proveedor) || a.patente.localeCompare(b.patente));

  const kmZona: PlanificadorData['kmZona'] = {};
  const desde = addDaysIso(hoy, -180);
  let cargasHoy = 0;
  for (const c of cargasRows) {
    const f = fechaIso(c['Fecha']);
    if (!f || !c['ID Carga']) continue;
    if (f === hoy) cargasHoy++;
    const km = numeroAR(c['Kilómetros']) ?? 0;
    if (f < desde || km <= 0) continue;
    const z = (kmZona[claveZona(c['Zona'] ?? '')] ??= { km: 0, cargas: 0 });
    z.km = (z.km * z.cargas + km) / (z.cargas + 1);
    z.cargas++;
  }

  return {
    hoy, dias, generado: new Date().toISOString(), lineas, stock: Object.fromEntries(Object.entries(stock).filter(([id, q]) => q > 0 && demandados.has(Number(id)))), ops: opsPlan,
    tarifaIdeal: tarifaVigente(tarifas, 'BENETTI', hoy) || null, excluidas, vehiculos, kmZona, cargasHoy, hoyHabil: esHabil(hoy),
  };
}
