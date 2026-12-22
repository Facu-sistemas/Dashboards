import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { conCachePersistente } from '@/lib/cache-persistente';
import { asignarFifo, type Despacho, type Fabricacion } from '@/lib/demora-fifo';
import { agregarAlGrupo, estadisticas, grupoVacio, sumarGrupos, type GrupoDemora } from '@/lib/demora-grupos';
import { origenDeOrden, type OrigenFabricacion } from '@/lib/demora-analisis';
import { getArgentinaTodayIso } from './oee';
import { familiasDeCategorias, type FamiliaRotacion } from './logistica-rotacion-politica';

/**
 * Demora de producción a remito (Logística > Cumplimiento de entrega y LOG-05 del Tablero central). Solo lectura.
 *
 * Se mide por UNIDAD, no por orden: cada unidad despachada se ata a la unidad fabricada de la que salió y la demora es
 *   días corridos entre el día del remito y el día de fin de la orden de producción (`date_finished`, "Fin" de Fabricación), mínimo 0.
 * Cómo se ata (ver `demora-fifo.ts`): primero por trazabilidad directa de Odoo (remito → recolección → movimiento terminado de la orden,
 * `move_orig_ids`), y lo que no tiene vínculo se asigna FIFO por producto con las órdenes terminadas más viejas con saldo, nunca con
 * fabricaciones posteriores al remito. La historia que se lee arranca el 1/1 del año anterior (stock inicial y fabricaciones de meses
 * anteriores). Una orden puede abastecer varios remitos y un remito consumir varias órdenes. Lo que no encuentra fabricación queda "sin
 * trazabilidad" (stock inicial, fabricado antes de la historia leída). La demora se asigna al mes del despacho; el promedio, el desvío y el
 * % dentro de objetivo se ponderan por unidades. Las devoluciones no cuentan; la reventa (no se fabrica) y la categoría PI / Block Espuma (producto intermedio) quedan afuera.
 */

const CUSTOMERS = 'Partners/Customers';
const ARG_UTC_OFFSET_H = 3;
/** Categoría "PI / Block Espuma" de Odoo (producto intermedio, bloques de espuma): se ignora en Logística, con sus subcategorías. */
export const BLOCK_ESPUMA_CATEG_ID = 26;
const CHUNK = 500;
const NIVELES = 5;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

const mesActual = () => getArgentinaTodayIso().slice(0, 7);
const utcInicioDia = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;
const fechaArgentina = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);

/** Una asignación de unidades de un remito a una orden de producción (renglón de la tabla de auditoría). */
export interface LineaDemora {
  /** Orden de producción. */
  mo: string;
  /** Día de fin de fabricación. */
  fab: string;
  remito: string;
  /** Día del remito (despacho). */
  fecha: string;
  cant: number;
  dias: number;
  metodo: 'directo' | 'fifo';
  /** 'pedido' = la orden se fabricó para un pedido de venta (origen S…); 'stock' = reposición (OP/…), sin origen o manual. */
  origen: OrigenFabricacion;
}

export interface ProductoDemora {
  id: number;
  nombre: string;
  categoria: string;
  familia: FamiliaRotacion;
  kanban: boolean;
  g: GrupoDemora;
  /** Unidades despachadas que no se pudieron atar a una fabricación. */
  sinTraza: number;
  lineas: LineaDemora[];
}

export interface DemoraMes {
  mes: string;
  futuro: boolean;
  productos: ProductoDemora[];
  /** Asignaciones por encima de lo producido o de lo despachado (validación: tiene que ser 0). */
  excesos: number;
}

interface MoveRow extends Record<string, unknown> {
  id: number;
  product_id: [number, string];
  quantity: number;
  date: string;
  move_orig_ids: number[];
  production_id: [number, string] | false;
  picking_id: [number, string] | false;
}

async function movimientosPorId(ids: number[]): Promise<MoveRow[]> {
  const out: MoveRow[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    out.push(...(await searchReadAll<MoveRow>({ model: 'stock.move', domain: [['id', 'in', ids.slice(i, i + CHUNK)]], fields: ['product_id', 'quantity', 'date', 'move_orig_ids', 'production_id'], context: { active_test: false } })));
  }
  return out;
}

const vacioMes = (mes: string): DemoraMes => ({ mes, futuro: mes > mesActual(), productos: [], excesos: 0 });

export function getDemoraMes(mes: string): Promise<DemoraMes> {
  return conCachePersistente('demora5', mes, mes < mesActual() ? TTL_CERRADO_MS : TTL_ABIERTO_MS, async () => {
    if (mes > mesActual()) return vacioMes(mes);
    return (await pasadaAnio(Number(mes.slice(0, 4)))).get(mes) ?? vacioMes(mes);
  });
}

/** Una sola pasada FIFO por año (historia desde el 1/1 anterior) que reparte los despachos del año en meses. */
function pasadaAnio(year: number): Promise<Map<string, DemoraMes>> {
  const ttl = year < Number(mesActual().slice(0, 4)) ? TTL_CERRADO_MS : TTL_ABIERTO_MS;
  return withTtlCache(`logistica:demora-pasada:${year}`, ttl, () => calcularAnio(year));
}

async function calcularAnio(year: number): Promise<Map<string, DemoraMes>> {
  const inicioHistoria = `${year - 1}-01-01`;
  const inicioAnio = `${year}-01-01`;
  const finExcl = `${year + 1}-01-01`;

  const entregas = await searchReadAll<MoveRow>({
    model: 'stock.move',
    domain: [
      ['state', '=', 'done'],
      ['location_dest_id.complete_name', '=', CUSTOMERS],
      ['picking_id.picking_type_code', '=', 'outgoing'],
      ['picking_id.origin', 'not ilike', 'Devolución'],
      ['date', '>=', utcInicioDia(inicioHistoria)],
      ['date', '<', utcInicioDia(finExcl)],
    ],
    fields: ['product_id', 'quantity', 'date', 'move_orig_ids', 'production_id', 'picking_id'],
  });

  // Trazabilidad directa: solo para los despachos del año (la historia anterior entra al FIFO sin resolver vínculos).
  const delAnio = entregas.filter((e) => fechaArgentina(e.date) >= inicioAnio);
  const mov = new Map<number, MoveRow>();
  let frontera = [...new Set(delAnio.flatMap((e) => e.move_orig_ids))];
  for (let nivel = 0; nivel < NIVELES && frontera.length; nivel++) {
    const filas = await movimientosPorId(frontera.filter((id) => !mov.has(id)));
    for (const f of filas) mov.set(f.id, f);
    frontera = [...new Set(filas.filter((f) => !f.production_id).flatMap((f) => f.move_orig_ids))].filter((id) => !mov.has(id));
  }
  const ordenesDe = (e: MoveRow): number[] => {
    const hallazgos = new Set<number>();
    const visto = new Set<number>();
    const subir = (ids: number[], prof: number) => {
      for (const id of ids) {
        const m = mov.get(id);
        if (!m || visto.has(id) || prof > NIVELES || m.product_id[0] !== e.product_id[0]) continue;
        visto.add(id);
        if (m.production_id) hallazgos.add(m.production_id[0]);
        else subir(m.move_orig_ids, prof + 1);
      }
    };
    subir(e.move_orig_ids, 1);
    return [...hallazgos];
  };

  // Productos con despachos en el año y su política (MTO) / familia. La reventa no se fabrica: queda afuera.
  const pids = [...new Set(delAnio.map((e) => e.product_id[0]))];
  const rutas = await searchReadAll<{ id: number; name: string }>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } });
  const rutasMto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  const meta = new Map<number, { nombre: string; categ: [number, string] | false; mto: boolean }>();
  for (let i = 0; i < pids.length; i += CHUNK) {
    const rows = await searchReadAll<{ id: number; display_name: string; categ_id: [number, string] | false; route_ids: number[] }>({ model: 'product.product', domain: [['id', 'in', pids.slice(i, i + CHUNK)]], fields: ['display_name', 'categ_id', 'route_ids'], context: { active_test: false } });
    for (const r of rows) meta.set(r.id, { nombre: r.display_name, categ: r.categ_id, mto: r.route_ids.some((x) => rutasMto.has(x)) });
  }
  const familias = await familiasDeCategorias([...new Set([...meta.values()].flatMap((m) => (m.categ ? [m.categ[0]] : [])))]);
  const familiaDe = (id: number): FamiliaRotacion => {
    const m = meta.get(id);
    return (m?.categ ? familias.get(m.categ[0]) : undefined) ?? 'otros';
  };
  const categsBlock = new Set<number>();
  const categIds = [...new Set([...meta.values()].flatMap((m) => (m.categ ? [m.categ[0]] : [])))];
  if (categIds.length) {
    const cats = await searchReadAll<{ id: number; parent_path: string }>({ model: 'product.category', domain: [['id', 'in', categIds]], fields: ['parent_path'] });
    for (const c of cats) if (String(c.parent_path ?? '').split('/').includes(String(BLOCK_ESPUMA_CATEG_ID))) categsBlock.add(c.id);
  }
  const esBlock = (id: number) => { const c = meta.get(id)?.categ; return !!c && categsBlock.has(c[0]); };
  const productosFab = pids.filter((id) => familiaDe(id) !== 'reventa' && !esBlock(id));

  // Órdenes terminadas de esos productos desde el inicio de la historia.
  const ordenes: { id: number; name: string; product_id: [number, string]; date_finished: string | false; qty_produced: number; product_qty: number; origin: string | false }[] = [];
  for (let i = 0; i < productosFab.length; i += CHUNK) {
    ordenes.push(
      ...(await searchReadAll<(typeof ordenes)[number]>({
        model: 'mrp.production',
        domain: [['state', '=', 'done'], ['product_id', 'in', productosFab.slice(i, i + CHUNK)], ['date_finished', '>=', utcInicioDia(inicioHistoria)], ['date_finished', '<', utcInicioDia(finExcl)]],
        fields: ['name', 'product_id', 'date_finished', 'qty_produced', 'product_qty', 'origin'],
      })),
    );
  }
  const fabsPorProducto = new Map<number, Fabricacion[]>();
  const origenMo = new Map<number, OrigenFabricacion>();
  for (const o of ordenes) {
    if (!o.date_finished) continue;
    const cantidad = o.qty_produced > 0 ? o.qty_produced : o.product_qty;
    if (!(cantidad > 0)) continue;
    origenMo.set(o.id, origenDeOrden(o.origin));
    const lista = fabsPorProducto.get(o.product_id[0]) ?? [];
    lista.push({ id: o.id, nombre: o.name, fecha: fechaArgentina(o.date_finished), cantidad });
    fabsPorProducto.set(o.product_id[0], lista);
  }
  const moPorProducto = new Map([...fabsPorProducto].map(([p, l]) => [p, new Set(l.map((f) => f.id))]));

  const despPorProducto = new Map<number, (Despacho & { mes: string })[]>();
  for (const e of entregas) {
    const pid = e.product_id[0];
    if (!(e.quantity > 0) || !productosFab.includes(pid)) continue;
    const fecha = fechaArgentina(e.date);
    const lista = despPorProducto.get(pid) ?? [];
    const propias = moPorProducto.get(pid);
    lista.push({ id: e.id, remito: e.picking_id ? e.picking_id[1] : `Mov. ${e.id}`, fecha, cantidad: e.quantity, ordenes: fecha >= inicioAnio ? ordenesDe(e).filter((o) => propias?.has(o)) : [], mes: fecha.slice(0, 7) });
    despPorProducto.set(pid, lista);
  }

  const meses = new Map<string, DemoraMes>();
  const hasta = mesActual();
  for (let i = 1; i <= 12; i++) {
    const mes = `${year}-${String(i).padStart(2, '0')}`;
    if (mes <= hasta) meses.set(mes, vacioMes(mes));
  }
  for (const [pid, desps] of despPorProducto) {
    const res = asignarFifo(fabsPorProducto.get(pid) ?? [], desps);
    const m = meta.get(pid);
    const porMes = new Map<string, ProductoDemora>();
    const prod = (mes: string): ProductoDemora => {
      let p = porMes.get(mes);
      if (!p) {
        p = { id: pid, nombre: m?.nombre ?? `Producto ${pid}`, categoria: m?.categ ? m.categ[1].replace(/^All\s*\/\s*/i, '').trim() : 'Sin categoría', familia: familiaDe(pid), kanban: m ? !m.mto : false, g: grupoVacio(), sinTraza: 0, lineas: [] };
        porMes.set(mes, p);
      }
      return p;
    };
    const dPorId = new Map(desps.map((d) => [d.id, d]));
    for (const d of desps) if (d.fecha >= inicioAnio) prod(d.mes).g.d += d.cantidad;
    const fPorId = new Map((fabsPorProducto.get(pid) ?? []).map((f) => [f.id, f]));
    for (const a of res.asignaciones) {
      const d = dPorId.get(a.despacho)!;
      if (d.fecha < inicioAnio) continue;
      const f = fPorId.get(a.fabricacion)!;
      const p = prod(d.mes);
      agregarAlGrupo(p.g, a.dias, a.cantidad);
      p.lineas.push({ mo: f.nombre, fab: f.fecha, remito: d.remito, fecha: d.fecha, cant: Math.round(a.cantidad * 1000) / 1000, dias: a.dias, metodo: a.metodo, origen: origenMo.get(a.fabricacion) ?? 'stock' });
    }
    for (const x of res.sinTrazabilidad) {
      const d = dPorId.get(x.despacho)!;
      if (d.fecha >= inicioAnio) prod(d.mes).sinTraza += x.cantidad;
    }
    for (const [mes, p] of porMes) {
      const dm = meses.get(mes);
      if (dm) dm.productos.push(p);
    }
    const dmExc = [...meses.values()][0];
    if (dmExc) dmExc.excesos += res.excesos;
  }
  return meses;
}

/** Evolutivo de los meses del año hasta el mes en curso; las líneas de auditoría solo vienen para los meses del período pedido (desde..hasta, índices 0-11). */
export async function getDemoraAnio(year: number, desde: number, hasta: number): Promise<{ year: number; desde: number; hasta: number; meses: DemoraMes[] }> {
  const nombres: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (m <= mesActual()) nombres.push(m);
  }
  const meses = await Promise.all(nombres.map(getDemoraMes));
  return {
    year,
    desde,
    hasta,
    meses: meses.map((m, i) => (i >= desde && i <= hasta ? m : { ...m, productos: m.productos.map((p) => ({ ...p, lineas: [] })) })),
  };
}

export interface ResumenMes {
  unidades: number;
  despachadas: number;
  promedio: number | null;
  desvio: number | null;
  cobertura: number | null;
}

/** Promedio ponderado, desvío y cobertura de un conjunto de productos. */
export function resumirDemora(productos: Pick<ProductoDemora, 'g'>[]): ResumenMes & ReturnType<typeof estadisticas> {
  const e = estadisticas(sumarGrupos(productos.map((p) => p.g)));
  return { ...e, unidades: e.unidadesVinculadas, despachadas: e.unidadesDespachadas };
}
