import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { addDaysIso } from '@/lib/date';
import { COLCHONES_CATEG_IDS, getArgentinaTodayIso } from './oee';

/**
 * Kanban de colchones (réplica de la página KANBAN del Power BI "Odoo.pbix"). Solo lectura.
 *
 * Qué es Kanban: producto de colchón (espumas, bases, resortes, EPS) que NO tiene tildada la ruta "Reabastecer sobre pedido (MTO)"
 * en Odoo. El Power BI lo tomaba a mano de la hoja ConfigKanban de Google Sheets; acá sale directo de Odoo.
 *
 * Color del block de poliéter: se entra a la lista de materiales del producto y se baja hasta el componente "<COLOR> PLACA …"
 * (la placa de espuma); el color del nombre de la placa es el color del block. Bases y resortes no tienen placa: van por categoría.
 *
 * Fórmulas (idénticas a las medidas de ()MedidasKanban del Power BI):
 *  - Pronóstico real = stock a mano + producción planificada (MO con fecha, no canceladas ni terminadas) − pendiente de entrega (saliente).
 *  - Demanda diaria = entregado a clientes en los últimos 90 días ÷ 90.
 *  - Lead time total = producción (días de la fecha planificada al fin de las MO terminadas) + logístico (días del pedido a la entrega).
 *  - Stock de seguridad = 1,65 × desvío de la demanda diaria × √lead time.
 *  - Punto de pedido = demanda diaria × lead time + stock de seguridad. Nivel máximo = punto de pedido + demanda diaria × lead time.
 *  - Las tres se escalan por el factor de capacidad: 1.280 (80 % de 1.600 lugares) ÷ nivel máximo de TODO el Kanban junto.
 *  - Estado: pronóstico ≤ seguridad rojo, ≤ punto de pedido amarillo, ≤ máximo verde, más que eso lila.
 */

const CUSTOMERS = 'Partners/Customers';
const SIN_AGENDAR = '2100-01-01';
const VENTANA_DEMANDA = 90;
/** El Power BI promedia todo el historial; acá se acota para no traer años de movimientos. */
const VENTANA_LEAD = 365;
const Z_SERVICIO = 1.65;
const CAPACIDAD_DEPOSITO = 1600;
const PORCENTAJE_KANBAN = 0.8;
const TTL_MS = 5 * 60_000;
const ARG_UTC_OFFSET_H = 3;

export type EstadoKanban = 'Rojo' | 'Amarillo' | 'Verde' | 'Lila';
export type OrigenColor = 'lista de materiales' | 'mismo modelo' | 'categoría' | 'sin dato';

export interface KanbanProducto {
  id: number;
  nombre: string;
  categoria: string;
  /** Color del block de poliéter (BASE / RESORTE / EPS para lo que no lleva placa). */
  color: string;
  origenColor: OrigenColor;
  /** Nombre de la placa de la que salió el color (para auditar). */
  placa: string | null;
  stock: number;
  saliente: number;
  planificada: number;
  pronostico: number;
  demanda90: number;
  demandaDiaria: number;
  desvio: number | null;
  leadProduccion: number | null;
  leadLogistico: number | null;
  leadTotal: number;
  /** Ya multiplicados por el factor de capacidad (los "(Cap)" del Power BI). */
  stockSeguridad: number;
  puntoPedido: number;
  nivelMaximo: number;
  estado: EstadoKanban;
}

export interface KanbanOp {
  id: number;
  referencia: string;
  producto: string;
  cantidad: number;
  /** null = sin planificar (fecha 2100). */
  fechaPlanificada: string | null;
  estado: string;
}

export interface KanbanData {
  hoy: string;
  factorCapacidad: number;
  capacidadKanban: number;
  /** Nivel máximo de todo el Kanban junto, sin escalar (el divisor del factor). */
  nivelMaximoTotal: number;
  colores: string[];
  productos: KanbanProducto[];
  opsKanban: KanbanOp[];
  opsNoKanban: KanbanOp[];
}

interface ProdRow extends Record<string, unknown> {
  id: number;
  display_name: string;
  categ_id: [number, string];
  route_ids: number[];
  qty_available: number;
  outgoing_qty: number;
  product_tmpl_id: [number, string];
  sale_ok: boolean;
}
interface BomRow extends Record<string, unknown> {
  id: number;
  product_id: [number, string] | false;
  product_tmpl_id: [number, string];
}
interface BomLineRow extends Record<string, unknown> {
  bom_id: [number, string];
  product_id: [number, string];
}
interface MoveRow extends Record<string, unknown> {
  product_id: [number, string];
  quantity: number;
  date: string;
  sale_line_id: [number, string] | false;
}
interface MoRow extends Record<string, unknown> {
  id: number;
  name: string;
  product_id: [number, string];
  product_qty: number;
  state: string;
  planning_date: string | false;
  date_finished: string | false;
}

const arDia = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const sinCodigo = (n: string) => n.replace(/^\[[^\]]*\]\s*/, '').trim();
const mediaDe = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Color de la placa: lo que está antes de "PLACA" ("CELESTE PLACA 140X190X20" → CELESTE). El poliéter "VERDE" de la hoja es VERDE CLARO. */
export function colorDePlaca(nombre: string): string | null {
  const m = sinCodigo(nombre).match(/^(.+?)\s+PLACA\b/i);
  if (!m) return null;
  const c = m[1]!.trim().toUpperCase();
  return c === 'VERDE' ? 'VERDE CLARO' : c;
}

function desvioPoblacional(v: number[]): number | null {
  if (!v.length) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
}

/** Baja por la lista de materiales de cada producto hasta encontrar la placa. */
async function colorPorLista(prods: ProdRow[]): Promise<Map<number, { color: string; placa: string }>> {
  const hallado = new Map<number, { color: string; placa: string }>();
  // raíz → productos a expandir en este nivel
  let frontera = new Map<number, number[]>(prods.map((p) => [p.id, [p.id]]));
  for (let nivel = 0; nivel < 4; nivel++) {
    const ids = [...new Set([...frontera.values()].flat())];
    if (!ids.length) break;
    const tmpls = await searchReadAll<{ id: number; product_tmpl_id: [number, string] } & Record<string, unknown>>({
      model: 'product.product',
      domain: [['id', 'in', ids]],
      fields: ['product_tmpl_id'],
      context: { active_test: false },
    });
    const tmplDe = new Map(tmpls.map((t) => [t.id, t.product_tmpl_id[0]]));
    const idsPorTmpl = new Map<number, number[]>();
    for (const [pid, tid] of tmplDe) idsPorTmpl.set(tid, [...(idsPorTmpl.get(tid) ?? []), pid]);
    const boms = await searchReadAll<BomRow>({
      model: 'mrp.bom',
      domain: [['type', '=', 'normal'], '|', ['product_id', 'in', ids], '&', ['product_id', '=', false], ['product_tmpl_id', 'in', [...idsPorTmpl.keys()]]],
      fields: ['product_id', 'product_tmpl_id'],
      order: 'sequence asc, id asc',
    });
    // La primera lista de cada producto (la de variante gana a la genérica de la plantilla).
    const bomDe = new Map<number, number>();
    for (const b of boms) {
      const para = b.product_id ? [b.product_id[0]] : (idsPorTmpl.get(b.product_tmpl_id[0]) ?? []);
      for (const pid of para) if (!bomDe.has(pid) || (b.product_id && para.length === 1)) bomDe.set(pid, b.id);
    }
    const lineas = bomDe.size
      ? await searchReadAll<BomLineRow>({ model: 'mrp.bom.line', domain: [['bom_id', 'in', [...new Set(bomDe.values())]]], fields: ['bom_id', 'product_id'] })
      : [];
    const compsDeBom = new Map<number, [number, string][]>();
    for (const l of lineas) compsDeBom.set(l.bom_id[0], [...(compsDeBom.get(l.bom_id[0]) ?? []), l.product_id]);

    const siguiente = new Map<number, number[]>();
    for (const [raiz, expandir] of frontera) {
      if (hallado.has(raiz)) continue;
      const proximos: number[] = [];
      for (const pid of expandir) {
        const bom = bomDe.get(pid);
        for (const [cid, cnombre] of bom ? (compsDeBom.get(bom) ?? []) : []) {
          const color = colorDePlaca(cnombre);
          if (color && !hallado.has(raiz)) hallado.set(raiz, { color, placa: sinCodigo(cnombre) });
          proximos.push(cid);
        }
      }
      if (!hallado.has(raiz) && proximos.length) siguiente.set(raiz, proximos);
    }
    frontera = siguiente;
  }
  return hallado;
}

async function cargarKanban(): Promise<KanbanData> {
  const hoy = getArgentinaTodayIso();

  // 1) Productos de colchón activos; Kanban = sin la ruta MTO.
  const rutas = await searchReadAll<{ id: number; name: string } & Record<string, unknown>>({
    model: 'stock.route',
    domain: [],
    fields: ['name'],
    context: { active_test: false },
  });
  const mto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  const todos = await searchReadAll<ProdRow>({
    model: 'product.product',
    domain: [['categ_id', 'in', COLCHONES_CATEG_IDS], ['sale_ok', '=', true]],
    fields: ['display_name', 'categ_id', 'route_ids', 'qty_available', 'outgoing_qty', 'product_tmpl_id', 'sale_ok'],
  });
  // La categoría genérica "Colchones" (id 5) solo tiene un producto de prueba: no entra.
  const prods = todos.filter((p) => p.categ_id[0] !== 5 && !p.route_ids.some((r) => mto.has(r)));
  const ids = prods.map((p) => p.id);
  const idSet = new Set(ids);

  // 2) Color del block.
  const porLista = await colorPorLista(prods.filter((p) => p.categ_id[1].includes('Espuma') || p.categ_id[1].endsWith('Colchones')));

  // 3) Producción: planificada y pendiente, y terminadas para el lead time.
  const desdeLead = addDaysIso(hoy, -VENTANA_LEAD);
  const [mosPend, mosHechas] = await Promise.all([
    searchReadAll<MoRow>({
      model: 'mrp.production',
      domain: [['product_id.categ_id', 'in', COLCHONES_CATEG_IDS], ['state', 'not in', ['done', 'cancel']]],
      fields: ['name', 'product_id', 'product_qty', 'state', 'planning_date'],
      order: 'planning_date asc, id asc',
    }),
    searchReadAll<MoRow>({
      model: 'mrp.production',
      domain: [['product_id', 'in', ids], ['state', '=', 'done'], ['date_finished', '>=', `${desdeLead} 03:00:00`]],
      fields: ['product_id', 'planning_date', 'date_finished'],
    }),
  ]);

  // 4) Entregas a clientes (demanda y lead time logístico).
  const entregas = await searchReadAll<MoveRow>({
    model: 'stock.move',
    domain: [['state', '=', 'done'], ['product_id', 'in', ids], ['location_dest_id.complete_name', '=', CUSTOMERS], ['date', '>=', `${desdeLead} 03:00:00`]],
    fields: ['product_id', 'quantity', 'date', 'sale_line_id'],
  });
  const lineaIds = [...new Set(entregas.flatMap((m) => (m.sale_line_id ? [m.sale_line_id[0]] : [])))];
  const ordenDeLinea = new Map<number, number>();
  for (let i = 0; i < lineaIds.length; i += 800) {
    const ls = await searchReadAll<{ id: number; order_id: [number, string] } & Record<string, unknown>>({
      model: 'sale.order.line',
      domain: [['id', 'in', lineaIds.slice(i, i + 800)]],
      fields: ['order_id'],
    });
    for (const l of ls) ordenDeLinea.set(l.id, l.order_id[0]);
  }
  const ordenIds = [...new Set(ordenDeLinea.values())];
  const fechaOrden = new Map<number, string>();
  for (let i = 0; i < ordenIds.length; i += 800) {
    const os = await searchReadAll<{ id: number; date_order: string } & Record<string, unknown>>({
      model: 'sale.order',
      domain: [['id', 'in', ordenIds.slice(i, i + 800)]],
      fields: ['date_order'],
    });
    for (const o of os) fechaOrden.set(o.id, arDia(o.date_order));
  }

  // 5) Agrupar por producto.
  const planificada = new Map<number, number>();
  for (const m of mosPend) {
    if (!m.planning_date || m.planning_date.slice(0, 10) === SIN_AGENDAR) continue;
    planificada.set(m.product_id[0], (planificada.get(m.product_id[0]) ?? 0) + m.product_qty);
  }
  const leadProdPorProd = new Map<number, number[]>();
  for (const m of mosHechas) {
    if (!m.planning_date || m.planning_date.slice(0, 10) === SIN_AGENDAR || !m.date_finished) continue;
    const l = diasEntre(m.planning_date.slice(0, 10), arDia(m.date_finished));
    leadProdPorProd.set(m.product_id[0], [...(leadProdPorProd.get(m.product_id[0]) ?? []), l]);
  }
  const limite90 = addDaysIso(hoy, -VENTANA_DEMANDA);
  const porDia = new Map<number, Map<string, number>>(); // producto → día → unidades (solo últimos 90 días)
  const leadLogPorProd = new Map<number, number[]>();
  for (const m of entregas) {
    const pid = m.product_id[0];
    const dia = arDia(m.date);
    if (dia >= limite90) {
      const mapa = porDia.get(pid) ?? new Map<string, number>();
      mapa.set(dia, (mapa.get(dia) ?? 0) + m.quantity);
      porDia.set(pid, mapa);
    }
    const ordenId = m.sale_line_id ? ordenDeLinea.get(m.sale_line_id[0]) : undefined;
    const fo = ordenId ? fechaOrden.get(ordenId) : undefined;
    if (fo) leadLogPorProd.set(pid, [...(leadLogPorProd.get(pid) ?? []), diasEntre(fo, dia)]);
  }

  // 6) Parámetros del conjunto completo (para el factor de capacidad: el Power BI evalúa el nivel máximo sobre todo el Kanban junto).
  const diasTotal = new Map<string, number>();
  for (const mapa of porDia.values()) for (const [d, q] of mapa) diasTotal.set(d, (diasTotal.get(d) ?? 0) + q);
  const Dtot = [...diasTotal.values()].reduce((a, b) => a + b, 0) / VENTANA_DEMANDA;
  const sigmaTot = desvioPoblacional([...diasTotal.values()]) ?? 0;
  const Ltot = (mediaDe([...leadProdPorProd.values()].flat()) ?? 0) + (mediaDe([...leadLogPorProd.values()].flat()) ?? 0);
  const ssTot = Z_SERVICIO * sigmaTot * Math.sqrt(Ltot);
  const nivelMaximoTotal = 2 * Dtot * Ltot + ssTot;
  const factor = nivelMaximoTotal > 0 ? (CAPACIDAD_DEPOSITO * PORCENTAJE_KANBAN) / nivelMaximoTotal : 0;

  // 7) Color: lista de materiales → mismo modelo → categoría.
  const modelo = (n: string) => sinCodigo(n).split(' ')[1] ?? '';
  const coloresPorModelo = new Map<string, Map<string, number>>();
  for (const p of prods) {
    const h = porLista.get(p.id);
    if (!h) continue;
    const m = modelo(p.display_name);
    const cuenta = coloresPorModelo.get(m) ?? new Map<string, number>();
    cuenta.set(h.color, (cuenta.get(h.color) ?? 0) + 1);
    coloresPorModelo.set(m, cuenta);
  }

  const productos: KanbanProducto[] = prods.map((p) => {
    const cat = p.categ_id[1];
    let color = '-';
    let origenColor: OrigenColor = 'sin dato';
    let placa: string | null = null;
    const h = porLista.get(p.id);
    if (h) {
      color = h.color;
      placa = h.placa;
      origenColor = 'lista de materiales';
    } else if (cat.includes('Bases')) {
      color = 'BASE';
      origenColor = 'categoría';
    } else if (cat.includes('Resorte')) {
      color = 'RESORTE';
      origenColor = 'categoría';
    } else if (cat.includes('Eps')) {
      color = 'EPS';
      origenColor = 'categoría';
    } else {
      const cuenta = coloresPorModelo.get(modelo(p.display_name));
      if (cuenta) {
        color = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]![0];
        origenColor = 'mismo modelo';
      }
    }

    const dias = porDia.get(p.id);
    const demanda90 = dias ? [...dias.values()].reduce((a, b) => a + b, 0) : 0;
    const D = demanda90 / VENTANA_DEMANDA;
    const desvio = dias ? desvioPoblacional([...dias.values()]) : null;
    const leadProduccion = mediaDe(leadProdPorProd.get(p.id) ?? []);
    const leadLogistico = mediaDe(leadLogPorProd.get(p.id) ?? []);
    const L = (leadProduccion ?? 0) + (leadLogistico ?? 0);
    const ss = Z_SERVICIO * (desvio ?? 0) * Math.sqrt(L);
    const pp = D * L + ss;
    const max = pp + D * L;
    const plan = planificada.get(p.id) ?? 0;
    const pronostico = p.qty_available + plan - p.outgoing_qty;
    const ssCap = ss * factor;
    const ppCap = pp * factor;
    const maxCap = max * factor;
    const estado: EstadoKanban = pronostico <= ssCap ? 'Rojo' : pronostico <= ppCap ? 'Amarillo' : pronostico <= maxCap ? 'Verde' : 'Lila';
    return {
      id: p.id,
      nombre: sinCodigo(p.display_name),
      categoria: cat,
      color,
      origenColor,
      placa,
      stock: r1(p.qty_available),
      saliente: r1(p.outgoing_qty),
      planificada: r1(plan),
      pronostico: r1(pronostico),
      demanda90: r1(demanda90),
      demandaDiaria: Math.round(D * 100) / 100,
      desvio: desvio === null ? null : Math.round(desvio * 100) / 100,
      leadProduccion: leadProduccion === null ? null : r1(leadProduccion),
      leadLogistico: leadLogistico === null ? null : r1(leadLogistico),
      leadTotal: r1(L),
      stockSeguridad: r1(ssCap),
      puntoPedido: r1(ppCap),
      nivelMaximo: r1(maxCap),
      estado,
    };
  });
  productos.sort((a, b) => b.pronostico - a.pronostico);

  const esKanban = new Set(ids);
  const aOp = (m: MoRow): KanbanOp => ({
    id: m.id,
    referencia: m.name,
    producto: sinCodigo(m.product_id[1]),
    cantidad: m.product_qty,
    fechaPlanificada: !m.planning_date || m.planning_date.slice(0, 10) === SIN_AGENDAR ? null : m.planning_date.slice(0, 10),
    estado: m.state,
  });
  const opsKanban = mosPend.filter((m) => idSet.has(m.product_id[0])).map(aOp);
  // Las que no son Kanban solo interesan sin planificar (lo que el Power BI llama fecha 2100).
  const opsNoKanban = mosPend.filter((m) => !esKanban.has(m.product_id[0])).map(aOp).filter((o) => o.fechaPlanificada === null);

  return {
    hoy,
    factorCapacidad: Math.round(factor * 1000) / 1000,
    capacidadKanban: CAPACIDAD_DEPOSITO * PORCENTAJE_KANBAN,
    nivelMaximoTotal: r1(nivelMaximoTotal),
    colores: [...new Set(productos.map((p) => p.color))].filter((c) => c !== '-' && c !== 'EPS').sort(),
    productos,
    opsKanban,
    opsNoKanban,
  };
}

export const getKanbanData = () => withTtlCache('logistica-kanban', TTL_MS, cargarKanban);
