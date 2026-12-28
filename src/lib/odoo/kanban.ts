import { readGroup, searchReadAll, searchReadPorLotes } from './client';
import { withTtlCache } from '@/lib/cache';
import { addDaysIso } from '@/lib/date';
import { COLCHONES_CATEG_IDS, getArgentinaTodayIso } from './oee';
import { calcularNiveles, clasificarOp, estadoPorPosicion, leadDeReposicion, serieDiaria, type ReglaLead } from '@/lib/kanban-niveles';
import parametros from '@/data/kanban-parametros.json';

/**
 * Kanban de colchones (réplica de la página KANBAN del Power BI "Odoo.pbix"). Solo lectura.
 *
 * Qué es Kanban lo decide Odoo: producto de colchón activo y vendible SIN la ruta "Reabastecer sobre pedido (MTO)". Tildar o
 * destildar MTO en el producto lo suma o lo saca del tablero (hasta 5 min de caché). El color del block sale de la hoja
 * ConfigKanban de Google Sheets (columna ColorBlock) y, si falta, de la lista de materiales (se baja hasta el componente
 * "<COLOR> PLACA …"; bases y resortes no tienen placa). La hoja ya no manda: queda de apoyo y las diferencias van en `comparacion`.
 *
 * Niveles (spec Martín 24/12, PROPUESTOS y no aprobados: los parámetros están en src/data/kanban-parametros.json y la técnica en kanban-niveles.ts):
 *  - Demanda = unidades PEDIDAS en pedidos confirmados (no lo despachado) de los últimos 90 días corridos, incluida la fecha de hoy y con los días sin pedidos en cero.
 *  - L = días de reposición real (supuesto declarado por modelo: Comfort 1, Select 2, otros 3), no pedido a entrega ni fecha planificada a fin de OP.
 *  - Punto de pedido = percentil 95 de la demanda acumulada en ventanas de L días. Seguridad = max(0, PP − demanda media × L), acotada a PP.
 *    Máximo = max(PP, percentil 95 de la demanda acumulada en ventanas de L + 1 días). Sin demanda: "Sin nivel" (excepción, no se fabrica sobre una señal inventada).
 *  - Pronóstico = stock a mano + OP factible (fecha de hoy hasta hoy + L) + OP vencidas (fecha ya pasada, sin terminar) − pendiente de entrega. No suma la sin planificar (2100) ni la posterior al horizonte.
 *  - Los niveles NO se escalan. La capacidad (2.000 físicas = 1.800 Kanban + 200 reserva No Kanban, bases incluidas) se compara aparte en kanban-capacidad.ts.
 *  - Estado: pronóstico ≤ seguridad rojo, ≤ punto de pedido amarillo, ≤ máximo verde, más que eso lila.
 */

/** Hoja de Google con la configuración (pestaña ConfigKanban). Tiene que estar compartida por enlace (así la lee también el Power BI). */
const HOJA_ID = '1S1MWqVv5pXdlEqaCT085xIBWUc_arDQpXxlOYMLtvyQ';
const CUSTOMERS = 'Partners/Customers';
const SIN_AGENDAR = '2100-01-01';
const VENTANA_DEMANDA = 90;
/** El Power BI promedia todo el historial; acá se acota para no traer años de movimientos. */
const VENTANA_LEAD = 365;
const TTL_MS = 5 * 60_000;
const ARG_UTC_OFFSET_H = 3;

export type EstadoKanban = 'Rojo' | 'Amarillo' | 'Verde' | 'Lila' | 'Sin nivel';
export type OrigenColor = 'hoja' | 'lista de materiales' | 'mismo modelo' | 'categoría' | 'sin dato';

export interface KanbanProducto {
  id: number;
  nombre: string;
  categoria: string;
  /** Color del block de poliéter (BASE / RESORTE / EPS para lo que no lleva placa). */
  color: string;
  origenColor: OrigenColor;
  /** Nombre de la placa de la que salió el color (para auditar). */
  placa: string | null;
  /** Color que da la lista de materiales de Odoo (para comparar con la hoja). */
  colorLista: string | null;
  stock: number;
  saliente: number;
  planificada: number;
  /** Parte de `planificada` con fecha ya vencida (OP atrasada, sin terminar). Suma al pronóstico junto con la OP factible. */
  planificadaAtrasada: number;
  pronostico: number;
  /** Costo unitario a costo contable (promedio de las capas de valoración con stock; si no hay, el costo estándar de la ficha). null = sin dato. */
  costoUnitario: number | null;
  costoOrigen: 'capas de valoración' | 'costo estándar (aproximado)' | 'sin dato';
  demanda90: number;
  demandaDiaria: number;
  desvio: number | null;
  /** Referencia observada: días de la fecha planificada al fin de las OP terminadas. No se usa en los niveles. */
  leadProduccion: number | null;
  leadLogistico: number | null;
  /** L usado en los niveles: días de reposición. */
  leadTotal: number;
  /** Niveles reales, sin factor de capacidad. */
  stockSeguridad: number;
  /** Cantidad de OP con fecha dentro del horizonte de reposición (hoy a hoy + L). Suma a la posición, igual que las vencidas. */
  opFactible: number;
  /** Cantidad de OP pendientes sin planificar (fecha 2100). No suma a la posición. */
  opSinPlanificar: number;
  /** De dónde sale L (siempre un supuesto mientras Planificación no lo valide). */
  leadOrigen: string;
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

export type TipoDiferencia =
  | 'hoja-kanban-odoo-mto'
  | 'odoo-sin-mto-hoja-no-kanban'
  | 'odoo-sin-mto-fuera-de-hoja'
  | 'hoja-kanban-no-existe-en-odoo'
  | 'nombre-distinto'
  | 'color-distinto';

export interface KanbanDiferencia {
  tipo: TipoDiferencia;
  producto: string;
  /** Cómo figura en la hoja, si es distinto. */
  nombreHoja: string | null;
  detalle: string;
}

export interface KanbanData {
  /** Productos que la hoja marca Kanban (aunque no existan en Odoo). */
  kanbanEnHoja: number;
  /** Productos de colchón activos y vendibles de Odoo sin la ruta MTO. */
  kanbanSegunOdoo: number;
  comparacion: KanbanDiferencia[];
  hoy: string;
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
  standard_price: number;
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

/** Para cruzar la hoja con Odoo aunque cambien espacios o ceros a la izquierda ("BASE OLIMPO 080X190" = "BASE OLIMPO 80X190"). */
const clave = (n: string) => n.toUpperCase().replace(/\s+/g, '').replace(/(^|[^0-9])0+(?=[0-9])/g, '$1');

interface ConfigHoja {
  nombre: string;
  esKanban: boolean;
  colorBlock: string;
}

function parseCsv(t: string): string[][] {
  const rows: string[][] = [];
  let r: string[] = [];
  let c = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          c += '"';
          i++;
        } else q = false;
      } else c += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      r.push(c);
      c = '';
    } else if (ch === '\n') {
      r.push(c);
      rows.push(r);
      r = [];
      c = '';
    } else if (ch !== '\r') c += ch;
  }
  if (c || r.length) {
    r.push(c);
    rows.push(r);
  }
  return rows;
}

/** Lee la pestaña ConfigKanban. Si un producto está repetido gana el primero (el Power BI también quita duplicados). */
async function leerConfigHoja(): Promise<Map<string, ConfigHoja>> {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${HOJA_ID}/gviz/tq?tqx=out:csv&sheet=ConfigKanban`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`No se pudo leer la hoja ConfigKanban (HTTP ${res.status}). ¿Sigue compartida por enlace?`);
  const filas = parseCsv(await res.text());
  const cab = filas[0]?.map((x) => x.trim().toLowerCase()) ?? [];
  const iP = cab.indexOf('producto');
  const iK = cab.indexOf('eskanban');
  const iC = cab.indexOf('colorblock');
  if (iP < 0 || iK < 0 || iC < 0) throw new Error('La hoja ConfigKanban no tiene las columnas Producto, EsKanban y ColorBlock.');
  const out = new Map<string, ConfigHoja>();
  for (const f of filas.slice(1)) {
    const nombre = f[iP]?.trim();
    if (!nombre || out.has(clave(nombre))) continue;
    out.set(clave(nombre), { nombre, esKanban: Number(f[iK]) === 1, colorBlock: (f[iC] ?? '').trim().toUpperCase() || '-' });
  }
  return out;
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
  // Rutas, hoja de Google y productos no dependen entre sí: se piden a la vez.
  // Si la hoja no responde, el tablero sigue andando con el color de la lista de materiales.
  const [rutas, hoja, todos, mosPend] = await Promise.all([
    searchReadAll<{ id: number; name: string } & Record<string, unknown>>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } }),
    leerConfigHoja().catch(() => new Map<string, ConfigHoja>()),
    searchReadAll<ProdRow>({
      model: 'product.product',
      domain: [['categ_id', 'in', COLCHONES_CATEG_IDS], ['sale_ok', '=', true]],
      fields: ['display_name', 'categ_id', 'route_ids', 'qty_available', 'outgoing_qty', 'standard_price', 'product_tmpl_id', 'sale_ok'],
    }),
    searchReadAll<MoRow>({
      model: 'mrp.production',
      domain: [['product_id.categ_id', 'in', COLCHONES_CATEG_IDS], ['state', 'not in', ['done', 'cancel']]],
      fields: ['name', 'product_id', 'product_qty', 'state', 'planning_date'],
      order: 'planning_date asc, id asc',
    }),
  ]);
  const mto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  // La categoría genérica "Colchones" (id 5) solo tiene un producto de prueba: no entra.
  const candidatos = todos.filter((p) => p.categ_id[0] !== 5);
  const tieneMto = (p: ProdRow) => p.route_ids.some((r) => mto.has(r));
  // Odoo manda: Kanban = colchón activo y vendible SIN la ruta MTO. La hoja queda solo como apoyo (color) y para la comparación.
  const prods = candidatos.filter((p) => !tieneMto(p));
  const ids = prods.map((p) => p.id);
  const idSet = new Set(ids);

  // 2) Color del block (baja por la lista de materiales), 3) producción terminada para el lead time y 4) entregas a clientes
  // (demanda y lead time logístico): las tres cadenas son independientes, corren a la vez.
  const desdeLead = addDaysIso(hoy, -VENTANA_LEAD);
  // Demanda = unidades pedidas confirmadas (no despachadas): un quiebre de stock no oculta demanda.
  const limite90 = addDaysIso(hoy, -(VENTANA_DEMANDA - 1));
  const pedidosDeLosUltimos90 = async () => {
    const lineas = await searchReadPorLotes<{ id: number; product_id: [number, string]; product_uom_qty: number; order_id: [number, string] } & Record<string, unknown>>(
      {
        model: 'sale.order.line',
        domain: [['order_id.state', 'in', ['sale', 'done']], ['order_id.date_order', '>=', `${limite90} 0${ARG_UTC_OFFSET_H}:00:00`]],
        fields: ['product_id', 'product_uom_qty', 'order_id'],
      },
      'product_id',
      ids,
      800
    );
    const fechaOrden = new Map<number, string>();
    for (const o of await searchReadPorLotes<{ id: number; date_order: string } & Record<string, unknown>>({ model: 'sale.order', fields: ['date_order'] }, 'id', [...new Set(lineas.map((l) => l.order_id[0]))], 800)) fechaOrden.set(o.id, arDia(o.date_order));
    return { lineas, fechaOrden };
  };
  // Costo contable actual: promedio de las capas de valoración con stock (mismo corte de capas corruptas que Rotación de stock).
  const capasDe = readGroup({
    model: 'stock.valuation.layer',
    domain: [['product_id', 'in', ids], ['value', '<', 1e12], ['value', '>', -1e12]],
    fields: ['quantity', 'value'],
    groupBy: ['product_id'],
    lazy: false,
  });
  const [capas, porLista, mosHechas, { lineas: lineasPedidas, fechaOrden }] = await Promise.all([
    capasDe,
    colorPorLista(prods.filter((p) => p.categ_id[1].includes('Espuma') || p.categ_id[1].endsWith('Colchones'))),
    searchReadAll<MoRow>({
      model: 'mrp.production',
      domain: [['product_id', 'in', ids], ['state', '=', 'done'], ['date_finished', '>=', `${desdeLead} 03:00:00`]],
      fields: ['product_id', 'planning_date', 'date_finished'],
    }),
    pedidosDeLosUltimos90(),
  ]);

  // 5) Agrupar por producto.
  const planificada = new Map<number, number>();
  const planificadaAtrasada = new Map<number, number>();
  const opsDe = new Map<number, { fecha: string | null; cantidad: number }[]>();
  for (const m of mosPend) {
    const sinFecha = !m.planning_date || m.planning_date.slice(0, 10) === SIN_AGENDAR;
    opsDe.set(m.product_id[0], [...(opsDe.get(m.product_id[0]) ?? []), { fecha: sinFecha ? null : arDia(m.planning_date as string), cantidad: m.product_qty }]);
    if (sinFecha) continue;
    planificada.set(m.product_id[0], (planificada.get(m.product_id[0]) ?? 0) + m.product_qty);
    if (arDia(m.planning_date as string) < hoy) planificadaAtrasada.set(m.product_id[0], (planificadaAtrasada.get(m.product_id[0]) ?? 0) + m.product_qty);
  }
  const costoCapas = new Map<number, number>();
  for (const g of capas as unknown as { product_id: [number, string] | false; quantity: number; value: number }[]) {
    if (g.product_id && Number(g.quantity) > 0.0001 && Number(g.value) > 0) costoCapas.set(g.product_id[0], Number(g.value) / Number(g.quantity));
  }
  const leadProdPorProd = new Map<number, number[]>();
  for (const m of mosHechas) {
    if (!m.planning_date || m.planning_date.slice(0, 10) === SIN_AGENDAR || !m.date_finished) continue;
    const l = diasEntre(m.planning_date.slice(0, 10), arDia(m.date_finished));
    leadProdPorProd.set(m.product_id[0], [...(leadProdPorProd.get(m.product_id[0]) ?? []), l]);
  }
  const porDia = new Map<number, Map<string, number>>(); // producto → día → unidades pedidas (últimos 90 días, incluido hoy)
  for (const l of lineasPedidas) {
    const dia = fechaOrden.get(l.order_id[0]);
    if (!dia || dia < limite90 || dia > hoy) continue;
    const mapa = porDia.get(l.product_id[0]) ?? new Map<string, number>();
    mapa.set(dia, (mapa.get(dia) ?? 0) + (Number(l.product_uom_qty) || 0));
    porDia.set(l.product_id[0], mapa);
  }
  const reglasLead = parametros.leadPorModelo as ReglaLead[];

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
    const cfg = hoja.get(clave(sinCodigo(p.display_name)));
    if (h) placa = h.placa;
    if (cfg && cfg.colorBlock !== '-') {
      color = cfg.colorBlock;
      origenColor = 'hoja';
    } else if (h) {
      color = h.color;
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
    const leadLogistico: number | null = null;
    const lead = leadDeReposicion(p.display_name, reglasLead, parametros.leadDefectoDias);
    const L = lead.dias;
    const niv = calcularNiveles(serieDiaria(dias ?? new Map(), hoy, VENTANA_DEMANDA, (iso, n) => addDaysIso(iso, -n)), L, parametros.percentil);
    const ss = niv.seguridad;
    const pp = niv.puntoPedido;
    const max = niv.maximo;
    const plan = planificada.get(p.id) ?? 0;
    const horizonte = addDaysIso(hoy, L);
    let opFactible = 0;
    let opSinPlanificar = 0;
    for (const o of opsDe.get(p.id) ?? []) {
      const c = clasificarOp(o.fecha, hoy, horizonte);
      if (c === 'factible') opFactible += o.cantidad;
      else if (c === 'sin-planificar') opSinPlanificar += o.cantidad;
    }
    const delCapas = costoCapas.get(p.id);
    const costoUnitario = delCapas ?? (p.standard_price > 0 ? p.standard_price : null);
    const costoOrigen: KanbanProducto['costoOrigen'] = delCapas !== undefined ? 'capas de valoración' : costoUnitario !== null ? 'costo estándar (aproximado)' : 'sin dato';
    // Las OP vencidas (fecha planificada ya pasada, sin terminar) suman: la planta las sigue fabricando (pedido de Logística, 28/12).
    const opVencida = planificadaAtrasada.get(p.id) ?? 0;
    const pronostico = p.qty_available + opFactible + opVencida - p.outgoing_qty;
    const estado: EstadoKanban = niv.conNivel ? estadoPorPosicion(pronostico, ss, pp, max) : 'Sin nivel';
    return {
      id: p.id,
      nombre: sinCodigo(p.display_name),
      categoria: cat,
      color,
      origenColor,
      placa,
      colorLista: h?.color ?? null,
      stock: r1(p.qty_available),
      saliente: r1(p.outgoing_qty),
      planificada: r1(plan),
      planificadaAtrasada: r1(planificadaAtrasada.get(p.id) ?? 0),
      pronostico: r1(pronostico),
      costoUnitario,
      costoOrigen,
      demanda90: r1(demanda90),
      demandaDiaria: Math.round(D * 100) / 100,
      desvio: desvio === null ? null : Math.round(desvio * 100) / 100,
      leadProduccion: leadProduccion === null ? null : r1(leadProduccion),
      leadLogistico,
      leadTotal: r1(L),
      stockSeguridad: r1(ss),
      opFactible: r1(opFactible),
      opSinPlanificar: r1(opSinPlanificar),
      leadOrigen: lead.origen,
      puntoPedido: r1(pp),
      nivelMaximo: r1(max),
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

  // 8) Comparación hoja ConfigKanban vs. Odoo (Kanban = sin MTO).
  const comparacion: KanbanDiferencia[] = [];
  const clavesOdoo = new Set(candidatos.map((p) => clave(sinCodigo(p.display_name))));
  for (const p of candidatos) {
    const nombre = sinCodigo(p.display_name);
    const cfg = hoja.get(clave(nombre));
    const conMto = tieneMto(p);
    if (cfg?.esKanban && cfg.nombre.toUpperCase().replace(/\s+/g, ' ') !== nombre.toUpperCase().replace(/\s+/g, ' ')) {
      comparacion.push({ tipo: 'nombre-distinto', producto: nombre, nombreHoja: cfg.nombre, detalle: 'Está en la hoja con otro nombre (espacios o ceros). El Power BI no los cruzaba; acá sí.' });
    }
    if (cfg?.esKanban && conMto) {
      comparacion.push({ tipo: 'hoja-kanban-odoo-mto', producto: nombre, nombreHoja: null, detalle: 'La hoja lo marca Kanban pero en Odoo tiene tildada la ruta MTO.' });
    } else if (!conMto && cfg && !cfg.esKanban) {
      comparacion.push({ tipo: 'odoo-sin-mto-hoja-no-kanban', producto: nombre, nombreHoja: null, detalle: 'En Odoo no tiene MTO (sería Kanban) pero la hoja lo marca como no Kanban.' });
    } else if (!conMto && !cfg) {
      comparacion.push({ tipo: 'odoo-sin-mto-fuera-de-hoja', producto: nombre, nombreHoja: null, detalle: 'En Odoo no tiene MTO (sería Kanban) pero no figura en la hoja.' });
    }
  }
  for (const c of hoja.values()) {
    if (c.esKanban && !clavesOdoo.has(clave(c.nombre))) {
      comparacion.push({ tipo: 'hoja-kanban-no-existe-en-odoo', producto: c.nombre, nombreHoja: null, detalle: 'La hoja lo marca Kanban pero no hay un producto activo y vendible con ese nombre en Odoo.' });
    }
  }
  for (const p of productos) {
    if (p.origenColor === 'hoja' && p.colorLista && p.colorLista !== p.color) {
      comparacion.push({ tipo: 'color-distinto', producto: p.nombre, nombreHoja: null, detalle: `La hoja dice ${p.color} y la lista de materiales da ${p.colorLista} (${p.placa}).` });
    }
  }

  return {
    kanbanEnHoja: [...hoja.values()].filter((c) => c.esKanban).length,
    kanbanSegunOdoo: candidatos.filter((p) => !tieneMto(p)).length,
    comparacion,
    hoy,
    colores: [...new Set(productos.map((p) => p.color))].filter((c) => c !== '-' && c !== 'EPS').sort(),
    productos,
    opsKanban,
    opsNoKanban,
  };
}

export const getKanbanData = () => withTtlCache('logistica-kanban-v5', TTL_MS, cargarKanban);
