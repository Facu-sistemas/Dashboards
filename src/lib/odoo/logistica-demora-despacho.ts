import { searchReadAll, searchReadPorLotes } from './client';
import { withTtlCache } from '@/lib/cache';
import { conCachePersistente } from '@/lib/cache-persistente';
import { asignarInicios, type Llegada, type MotivoNoCalculable, type Salida, type Tramo } from '@/lib/demora-logistica';
import { getArgentinaTodayIso } from './oee';
import type { OdooDomain } from './types';
import { familiasDeCategorias, type FamiliaRotacion } from './logistica-rotacion-politica';

/**
 * LOG 05 · Demora logística de despacho (Logística > Cumplimiento de entrega y Tablero central). Solo lectura.
 *
 * Por unidad despachada a cliente: días corridos desde que tuvo demanda confirmada y stock apto a la vez hasta su despacho.
 *  - Demanda: fecha de confirmación (`date_order`) del pedido de la línea de venta del movimiento (`stock.move.sale_line_id`).
 *  - Disponibilidad: cola FIFO por variante de lo que entra al depósito apto (producción, recepciones, devoluciones aptas, ajustes) menos lo que sale.
 *    El saldo inicial de la historia se estima con el stock de hoy (`stock.quant`) y los movimientos leídos.
 *  - Depósito apto: ubicaciones internas de WH sin Control de calidad, En reparación, Entrada, Pre-producción, Oficina técnica ni Poliéster, y sin
 *    las de Partners. Los movimientos entre ubicaciones aptas (Existencias → Salida) no reinician el reloj.
 * La historia que se lee arranca el 1/1 del año anterior. Universo: producto terminado de Colchones (incluye bases), Sillones y Reventa; sin materias
 * primas, PI / Block Espuma, scrap ni servicios. Kanban = colchón sin la ruta MTO (hoy Kanban solo existe en Colchones); Sillones y Reventa son No Kanban.
 */

const CUSTOMERS = 'Partners/Customers';
const ARG_UTC_OFFSET_H = 3;
const CHUNK = 400;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;
const NO_APTA = /Control de calidad|En reparacion|Entrada|PRE-PRODUCCION|Preproducci|OFICINA|Poliester/i;

export const BLOCK_ESPUMA_CATEG_ID = 26;
/** Fichas que no son producto terminado despachable aunque cuelguen de una categoría de venta (insumo de oficina, producto de prueba). Mismo criterio en LOG 04. */
export const FICHAS_EXCLUIDAS = /PRODUCTO DE PRUEBA|PLOTTER/i;
const mesActual = () => getArgentinaTodayIso().slice(0, 7);
const utcInicioDia = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;
const fechaArgentina = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);

export interface ProductoLog05 {
  id: number;
  nombre: string;
  /** Categoría de Odoo sin la raíz "All". */
  categoria: string;
  familia: Exclude<FamiliaRotacion, 'otros'>;
  kanban: boolean;
}

/** Despachos de un producto, una zona y un día. `h` = unidades calculables por días de demora; `nc` = unidades sin inicio por motivo. */
export interface RegistroLog05 {
  /** Fecha de despacho (día en Argentina). */
  f: string;
  /** Producto (variante). */
  p: number;
  /** Región del remito (0 = sin región). */
  z: number;
  /** Unidades despachadas elegibles (calculables o no). */
  d: number;
  h: Record<number, number>;
  nc: Partial<Record<MotivoNoCalculable, number>>;
}

/** Una porción de un remito con su inicio y sus días (auditoría). */
export interface LineaLog05 {
  /** Identificador del movimiento de stock (stock.move) del despacho. */
  movimiento: number;
  producto: number;
  remito: string;
  pedido: string;
  /** Línea del pedido de venta (sale.order.line). */
  linea: string;
  cliente: string;
  zona: string;
  despacho: string;
  cantidad: number;
  /** Fecha de confirmación del pedido (demanda) y fecha en que la unidad quedó disponible en el depósito apto. */
  demanda: string | null;
  ingreso: string | null;
  inicio: string | null;
  fuente: 'demanda' | 'disponibilidad' | null;
  dias: number | null;
  motivo?: MotivoNoCalculable;
}

export interface MesLog05 {
  mes: string;
  futuro: boolean;
  registros: RegistroLog05[];
  /** Despachos de otros depósitos (no WH) que quedan fuera del indicador, en unidades. */
  otrosDepositos: number;
}

export interface CatalogoLog05 {
  productos: ProductoLog05[];
  zonas: { id: number; nombre: string }[];
}

interface Pasada {
  meses: Map<string, MesLog05>;
  lineas: Map<string, LineaLog05[]>;
  productos: Map<number, ProductoLog05>;
  zonas: Map<number, string>;
  /** Unidades cuya cola no cerró (saldo inicial negativo, ajustes): control de la reconstrucción. */
  saldoInicialNegativo: number;
}

type Mov = Record<string, unknown> & { id: number; product_id: [number, string]; quantity: number; date: string };
interface Entrega extends Mov {
  picking_id: [number, string] | false;
  sale_line_id: [number, string] | false;
  location_id: [number, string];
}

/** Ubicaciones internas del depósito apto (ver arriba): las usa también LOG 04 · Composición del stock. */
export async function getUbicacionesAptas(): Promise<number[]> {
  const internas = await searchReadAll<{ id: number; complete_name: string } & Record<string, unknown>>({ model: 'stock.location', domain: [['usage', '=', 'internal']], fields: ['complete_name'], context: { active_test: false } });
  return internas.filter((l) => l.complete_name.startsWith('WH/') && !NO_APTA.test(l.complete_name)).map((l) => l.id);
}

const vacioMes = (mes: string): MesLog05 => ({ mes, futuro: mes > mesActual(), registros: [], otrosDepositos: 0 });

function pasadaAnio(year: number): Promise<Pasada> {
  const ttl = year < Number(mesActual().slice(0, 4)) ? TTL_CERRADO_MS : TTL_ABIERTO_MS;
  return withTtlCache(`logistica:log05-pasada:${year}`, ttl, () => calcularAnio(year));
}

async function calcularAnio(year: number): Promise<Pasada> {
  const inicioHistoria = `${year - 1}-01-01`;
  const inicioAnio = `${year}-01-01`;
  const finExcl = `${year + 1}-01-01`;
  const desdeUtc = utcInicioDia(inicioHistoria);

  const aptas = await getUbicacionesAptas();

  // Despachos a cliente desde el depósito apto (sin devoluciones), de la historia al fin del año.
  const entregasTodas = await searchReadAll<Entrega>({
    model: 'stock.move',
    domain: [
      ['state', '=', 'done'],
      ['location_dest_id.complete_name', '=', CUSTOMERS],
      ['picking_id.picking_type_code', '=', 'outgoing'],
      // Los remitos con origen "Devolución de WH/IN/…" no son despachos, salvo que el movimiento esté ligado a una línea de pedido de venta (hay casos así a clientes reales).
      '|',
      ['picking_id.origin', 'not ilike', 'Devolución'],
      ['sale_line_id', '!=', false],
      ['date', '>=', desdeUtc],
      ['date', '<', utcInicioDia(finExcl)],
    ],
    fields: ['product_id', 'quantity', 'date', 'picking_id', 'sale_line_id', 'location_id'],
  });
  const aptSet = new Set(aptas);
  const entregas = entregasTodas.filter((e) => aptSet.has(e.location_id[0]));
  const otrosPorMes = new Map<string, number>();
  for (const e of entregasTodas) {
    if (aptSet.has(e.location_id[0])) continue;
    const mes = fechaArgentina(e.date).slice(0, 7);
    otrosPorMes.set(mes, (otrosPorMes.get(mes) ?? 0) + e.quantity);
  }

  // Productos con despachos: familia, política y universo.
  const pidsTodos = [...new Set(entregas.map((e) => e.product_id[0]))];
  const rutas = await searchReadAll<{ id: number; name: string } & Record<string, unknown>>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } });
  const rutasMto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  const prodRows = await searchReadPorLotes<{ id: number; display_name: string; categ_id: [number, string] | false; route_ids: number[] } & Record<string, unknown>>(
    { model: 'product.product', fields: ['display_name', 'categ_id', 'route_ids'], context: { active_test: false } },
    'id',
    pidsTodos,
    CHUNK
  );
  const categIds = [...new Set(prodRows.flatMap((r) => (r.categ_id ? [r.categ_id[0]] : [])))];
  const familias = await familiasDeCategorias(categIds);
  const bloques = new Set<number>();
  if (categIds.length) {
    const cats = await searchReadAll<{ id: number; parent_path: string } & Record<string, unknown>>({ model: 'product.category', domain: [['id', 'in', categIds]], fields: ['parent_path'] });
    for (const c of cats) if (String(c.parent_path ?? '').split('/').includes(String(BLOCK_ESPUMA_CATEG_ID))) bloques.add(c.id);
  }
  const productos = new Map<number, ProductoLog05>();
  for (const r of prodRows) {
    const fam = r.categ_id ? familias.get(r.categ_id[0]) : undefined;
    if (!r.categ_id || !fam || fam === 'otros' || bloques.has(r.categ_id[0]) || FICHAS_EXCLUIDAS.test(r.display_name)) continue;
    productos.set(r.id, {
      id: r.id,
      nombre: r.display_name,
      categoria: r.categ_id[1].replace(/^All\s*\/\s*/i, '').trim(),
      familia: fam,
      kanban: fam === 'colchones' && !r.route_ids.some((x) => rutasMto.has(x)),
    });
  }
  const pids = [...productos.keys()];
  const entregasElegibles = entregas.filter((e) => productos.has(e.product_id[0]) && e.quantity > 0);

  // Entradas y salidas del depósito apto por producto (sin los movimientos entre ubicaciones aptas).
  const dominioBase: OdooDomain = [['state', '=', 'done'], ['date', '>=', desdeUtc]];
  const llegadasRows = await searchReadPorLotes<Mov>(
    { model: 'stock.move', domain: [...dominioBase, ['location_dest_id', 'in', aptas], ['location_id', 'not in', aptas]], fields: ['product_id', 'quantity', 'date'] },
    'product_id',
    pids,
    CHUNK
  );
  const salidasRows = await searchReadPorLotes<Mov>(
    { model: 'stock.move', domain: [...dominioBase, ['location_id', 'in', aptas], ['location_dest_id', 'not in', aptas]], fields: ['product_id', 'quantity', 'date'] },
    'product_id',
    pids,
    CHUNK
  );
  const quants = await searchReadPorLotes<{ product_id: [number, string]; quantity: number } & Record<string, unknown>>(
    { model: 'stock.quant', domain: [['location_id', 'in', aptas]], fields: ['product_id', 'quantity'] },
    'product_id',
    pids,
    CHUNK
  );

  // Pedidos, clientes y regiones.
  const lineaIds = [...new Set(entregasElegibles.flatMap((e) => (e.sale_line_id ? [e.sale_line_id[0]] : [])))];
  const lineas = await searchReadPorLotes<{ id: number; order_id: [number, string] } & Record<string, unknown>>({ model: 'sale.order.line', fields: ['order_id'], context: { active_test: false } }, 'id', lineaIds, CHUNK);
  const ordenDeLinea = new Map(lineas.map((l) => [l.id, l.order_id[0]]));
  const ordenIds = [...new Set(lineas.map((l) => l.order_id[0]))];
  const ordenes = await searchReadPorLotes<{ id: number; name: string; date_order: string | false; partner_id: [number, string] | false } & Record<string, unknown>>(
    { model: 'sale.order', fields: ['name', 'date_order', 'partner_id'], context: { active_test: false } },
    'id',
    ordenIds,
    CHUNK
  );
  const orden = new Map(ordenes.map((o) => [o.id, o]));
  const pickIds = [...new Set(entregasElegibles.flatMap((e) => (e.picking_id ? [e.picking_id[0]] : [])))];
  const pickings = await searchReadPorLotes<{ id: number; region_id: [number, string] | false } & Record<string, unknown>>({ model: 'stock.picking', fields: ['region_id'], context: { active_test: false } }, 'id', pickIds, CHUNK);
  const regionDe = new Map(pickings.map((p) => [p.id, p.region_id]));
  const zonas = new Map<number, string>();
  for (const p of pickings) if (p.region_id) zonas.set(p.region_id[0], p.region_id[1]);

  // Cola FIFO por producto.
  const llegPor = new Map<number, Llegada[]>();
  const totalLlegadas = new Map<number, number>();
  for (const m of llegadasRows) {
    if (!(m.quantity > 0)) continue;
    const l = llegPor.get(m.product_id[0]) ?? [];
    l.push({ fecha: fechaArgentina(m.date), t: m.date, cantidad: m.quantity });
    llegPor.set(m.product_id[0], l);
    totalLlegadas.set(m.product_id[0], (totalLlegadas.get(m.product_id[0]) ?? 0) + m.quantity);
  }
  const salPor = new Map<number, Salida[]>();
  const totalSalidas = new Map<number, number>();
  const sumarSalida = (pid: number, s: Salida) => {
    const l = salPor.get(pid) ?? [];
    l.push(s);
    salPor.set(pid, l);
    totalSalidas.set(pid, (totalSalidas.get(pid) ?? 0) + s.cantidad);
  };
  // Toda salida del depósito apto consume unidades de la cola, también las que van a Partners/Customers pero no son despachos del indicador (devoluciones a
  // proveedor, remitos con origen "Devolución"): si no consumieran, quedarían unidades viejas fantasma al frente de la cola y inflarían las demoras.
  const idsDespacho = new Set(entregasElegibles.map((e) => e.id));
  for (const m of salidasRows) if (m.quantity > 0 && !idsDespacho.has(m.id)) sumarSalida(m.product_id[0], { id: m.id, fecha: fechaArgentina(m.date), t: m.date, cantidad: m.quantity, aCliente: false, demanda: null });
  const metaSalida = new Map<number, Entrega>();
  for (const e of entregasElegibles) {
    metaSalida.set(e.id, e);
    const so = e.sale_line_id ? orden.get(ordenDeLinea.get(e.sale_line_id[0]) ?? -1) : undefined;
    sumarSalida(e.product_id[0], { id: e.id, fecha: fechaArgentina(e.date), t: e.date, cantidad: e.quantity, aCliente: true, demanda: so?.date_order ? fechaArgentina(so.date_order) : null });
  }
  const stockHoy = new Map<number, number>();
  for (const q of quants) stockHoy.set(q.product_id[0], (stockHoy.get(q.product_id[0]) ?? 0) + q.quantity);

  const meses = new Map<string, MesLog05>();
  const lineasMes = new Map<string, LineaLog05[]>();
  const hasta = mesActual();
  for (let i = 1; i <= 12; i++) {
    const mes = `${year}-${String(i).padStart(2, '0')}`;
    meses.set(mes, vacioMes(mes));
    if (mes <= hasta) lineasMes.set(mes, []);
  }
  for (const [mes, u] of otrosPorMes) {
    const m = meses.get(mes);
    if (m) m.otrosDepositos += u;
  }

  let saldoNegativo = 0;
  for (const pid of pids) {
    const salidas = salPor.get(pid) ?? [];
    if (!salidas.some((s) => s.aCliente)) continue;
    // Saldo inicial = lo que hoy hay + lo que salió − lo que entró; si da negativo la reconstrucción no cierra y se informa.
    const crudo = (stockHoy.get(pid) ?? 0) + (totalSalidas.get(pid) ?? 0) - (totalLlegadas.get(pid) ?? 0);
    if (crudo < -1e-9) saldoNegativo += -crudo;
    const tramos = asignarInicios({ stockInicial: Math.max(0, crudo), inicioHistoria, llegadas: llegPor.get(pid) ?? [], salidas });
    const porSalida = new Map<number, Tramo[]>();
    for (const t of tramos) porSalida.set(t.salida, [...(porSalida.get(t.salida) ?? []), t]);
    const acum = new Map<string, RegistroLog05>();
    for (const [sid, ts] of porSalida) {
      const e = metaSalida.get(sid)!;
      const fecha = fechaArgentina(e.date);
      if (fecha < inicioAnio) continue;
      const mes = fecha.slice(0, 7);
      const zona = (e.picking_id ? regionDe.get(e.picking_id[0]) : false) || false;
      const z = zona ? zona[0] : 0;
      const clave = `${fecha}|${z}`;
      let r = acum.get(clave);
      if (!r) {
        r = { f: fecha, p: pid, z, d: 0, h: {}, nc: {} };
        acum.set(clave, r);
      }
      const so = e.sale_line_id ? orden.get(ordenDeLinea.get(e.sale_line_id[0]) ?? -1) : undefined;
      for (const t of ts) {
        r.d += t.cantidad;
        if (t.dias === null) r.nc[t.motivo ?? 'sin-stock-reconstruido'] = (r.nc[t.motivo ?? 'sin-stock-reconstruido'] ?? 0) + t.cantidad;
        else r.h[t.dias] = (r.h[t.dias] ?? 0) + t.cantidad;
        lineasMes.get(mes)?.push({
          movimiento: e.id,
          producto: pid,
          remito: e.picking_id ? e.picking_id[1] : `Mov. ${e.id}`,
          pedido: so?.name ?? '—',
          linea: e.sale_line_id ? e.sale_line_id[1] : '—',
          cliente: so?.partner_id ? so.partner_id[1] : '—',
          zona: zona ? zona[1] : 'Sin región',
          despacho: fecha,
          cantidad: Math.round(t.cantidad * 1000) / 1000,
          demanda: t.demanda ?? null,
          ingreso: t.ingreso ?? null,
          inicio: t.inicio,
          fuente: t.fuente,
          dias: t.dias,
          motivo: t.motivo,
        });
      }
    }
    for (const r of acum.values()) meses.get(r.f.slice(0, 7))?.registros.push(r);
  }
  return { meses, lineas: lineasMes, productos, zonas, saldoInicialNegativo: saldoNegativo };
}

export function getDemoraDespachoMes(mes: string): Promise<MesLog05> {
  return conCachePersistente('log05c', mes, mes < mesActual() ? TTL_CERRADO_MS : TTL_ABIERTO_MS, async () => {
    if (mes > mesActual()) return vacioMes(mes);
    return (await pasadaAnio(Number(mes.slice(0, 4)))).meses.get(mes) ?? vacioMes(mes);
  });
}

export interface DemoraDespachoAnio {
  year: number;
  desde: number;
  hasta: number;
  meses: MesLog05[];
  catalogo: CatalogoLog05;
  /** Unidades de saldo inicial que la reconstrucción no pudo cerrar (control). */
  saldoInicialNegativo: number;
}

/** Todos los meses del año hasta el actual (con registros por producto, zona y día) y el catálogo de productos y zonas. */
export async function getDemoraDespachoAnio(year: number, desde: number, hasta: number): Promise<DemoraDespachoAnio> {
  const pasada = await pasadaAnio(year);
  const nombres: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (m <= mesActual()) nombres.push(m);
  }
  const meses = await Promise.all(nombres.map(getDemoraDespachoMes));
  const usados = new Set(meses.flatMap((m) => m.registros.map((r) => r.p)));
  return {
    year,
    desde,
    hasta,
    // Fuera del período pedido solo se mandan los registros agregados por producto y zona del mes (para el evolutivo mensual).
    meses: meses.map((m, i) => (i >= desde && i <= hasta ? m : { ...m, registros: compactarPorMes(m.registros) })),
    catalogo: {
      productos: [...usados].flatMap((id) => (pasada.productos.get(id) ? [pasada.productos.get(id)!] : [])),
      zonas: [...pasada.zonas].map(([id, nombre]) => ({ id, nombre })),
    },
    saldoInicialNegativo: pasada.saldoInicialNegativo,
  };
}

/** Une los registros de un mes por producto y zona (se pierde el día, alcanza para el evolutivo mensual). */
function compactarPorMes(registros: RegistroLog05[]): RegistroLog05[] {
  const out = new Map<string, RegistroLog05>();
  for (const r of registros) {
    const k = `${r.p}|${r.z}`;
    const a = out.get(k) ?? { f: r.f.slice(0, 7), p: r.p, z: r.z, d: 0, h: {}, nc: {} };
    a.d += r.d;
    for (const [d, c] of Object.entries(r.h)) a.h[Number(d)] = (a.h[Number(d)] ?? 0) + c;
    for (const [m, c] of Object.entries(r.nc)) a.nc[m as MotivoNoCalculable] = (a.nc[m as MotivoNoCalculable] ?? 0) + (c ?? 0);
    out.set(k, a);
  }
  return [...out.values()];
}

/** Líneas de auditoría (una por porción de remito) de los meses del período, para el detalle y la exportación. */
export async function getAuditoriaDespacho(year: number, desde: number, hasta: number): Promise<{ productos: ProductoLog05[]; lineas: LineaLog05[] }> {
  const pasada = await pasadaAnio(year);
  const lineas: LineaLog05[] = [];
  for (let i = desde; i <= hasta; i++) lineas.push(...(pasada.lineas.get(`${year}-${String(i + 1).padStart(2, '0')}`) ?? []));
  const usados = new Set(lineas.map((l) => l.producto));
  return { productos: [...usados].flatMap((id) => (pasada.productos.get(id) ? [pasada.productos.get(id)!] : [])), lineas };
}
