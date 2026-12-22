import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { getKanbanData } from './kanban';
import { familiasDeCategorias, type FamiliaRotacion } from './logistica-rotacion-politica';

/**
 * Demora de producción a remito (Logística > Cumplimiento de entrega y LOG-05 del Tablero central). Solo lectura.
 *
 * Para cada orden de producción terminada de un producto final se mira cuándo salió en un remito a cliente:
 *   demora = día del último remito de esa orden (en el mes) − día en que se cerró la orden (`date_finished`, la columna "Fin" de Fabricación).
 * La unión orden → remito es la cadena de movimientos de Odoo: movimiento terminado de la orden → recolección → remito de salida a
 * Partners/Customers (`move_orig_ids`). Se cuenta por orden y se agrupa por PRODUCTO (no por cliente). Las devoluciones no cuentan.
 * Un remito que sale el mismo día o antes de que se cierre la orden (la orden se cerró tarde en el sistema) cuenta 0 días.
 * Mes de una orden = el mes del remito. Los remitos de productos que no se fabrican (reventa) o cuya cadena no llega a una orden
 * (producto fabricado para stock, sin vínculo en Odoo) no tienen demora medible: se informan aparte como "sin orden unida".
 */

const CUSTOMERS = 'Partners/Customers';
const ARG_UTC_OFFSET_H = 3;
const CHUNK = 500;
const NIVELES = 5;
const TTL_ABIERTO_MS = 5 * 60_000;
const TTL_CERRADO_MS = 6 * 60 * 60_000;

const mesActual = () => getArgentinaTodayIso().slice(0, 7);
const utcInicioDia = (iso: string) => `${iso} 0${ARG_UTC_OFFSET_H}:00:00`;
const fechaArgentina = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);
const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

export interface ProductoDemora {
  id: number;
  nombre: string;
  categoria: string;
  familia: FamiliaRotacion;
  kanban: boolean;
  /** Demora en días de cada orden del mes que salió en un remito (una entrada por orden). */
  dias: number[];
  unidades: number;
}

export interface DemoraMes {
  mes: string;
  futuro: boolean;
  productos: ProductoDemora[];
  /** Renglones de remito a cliente del mes (productos finales) y cuántos se pudieron unir a una orden de producción. */
  renglones: number;
  renglonesUnidos: number;
}

interface MoveRow extends Record<string, unknown> {
  id: number;
  product_id: [number, string];
  quantity: number;
  date: string;
  move_orig_ids: number[];
  production_id: [number, string] | false;
}

async function movimientosPorId(ids: number[]): Promise<MoveRow[]> {
  const out: MoveRow[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    out.push(...(await searchReadAll<MoveRow>({ model: 'stock.move', domain: [['id', 'in', ids.slice(i, i + CHUNK)]], fields: ['product_id', 'quantity', 'date', 'move_orig_ids', 'production_id'], context: { active_test: false } })));
  }
  return out;
}

export function getDemoraMes(mes: string): Promise<DemoraMes> {
  return withTtlCache(`logistica:demora-remito:${mes}`, mes < mesActual() ? TTL_CERRADO_MS : TTL_ABIERTO_MS, () => compute(mes));
}

async function compute(mes: string): Promise<DemoraMes> {
  const vacio: DemoraMes = { mes, futuro: mes > mesActual(), productos: [], renglones: 0, renglonesUnidos: 0 };
  if (vacio.futuro) return vacio;
  const { start, endExclusive } = monthBounds(mes);

  const entregas = await searchReadAll<MoveRow>({
    model: 'stock.move',
    domain: [
      ['state', '=', 'done'],
      ['location_dest_id.complete_name', '=', CUSTOMERS],
      ['picking_id.picking_type_code', '=', 'outgoing'],
      ['picking_id.origin', 'not ilike', 'Devolución'],
      ['picking_id.date_done', '>=', utcInicioDia(start)],
      ['picking_id.date_done', '<', utcInicioDia(endExclusive)],
    ],
    fields: ['product_id', 'quantity', 'date', 'move_orig_ids', 'production_id'],
  });
  if (!entregas.length) return vacio;

  // Sube por la cadena de movimientos hasta el movimiento terminado de una orden de producción.
  const mov = new Map<number, MoveRow>();
  let frontera = [...new Set(entregas.flatMap((e) => e.move_orig_ids))];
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

  const ordenIds = new Set<number>();
  const vinculos = entregas.map((e) => ({ e, ordenes: ordenesDe(e) }));
  for (const v of vinculos) v.ordenes.forEach((o) => ordenIds.add(o));
  const cierre = new Map<number, string>();
  const ids = [...ordenIds];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = await searchReadAll<{ id: number; date_finished: string | false }>({ model: 'mrp.production', domain: [['id', 'in', ids.slice(i, i + CHUNK)], ['state', '=', 'done']], fields: ['date_finished'] });
    for (const r of rows) if (r.date_finished) cierre.set(r.id, fechaArgentina(r.date_finished));
  }

  // Por orden: último remito del mes. Por producto: las demoras de sus órdenes.
  const ultimoRemito = new Map<string, { producto: number; remito: string; cierre: string; qty: number }>();
  let unidos = 0;
  for (const { e, ordenes } of vinculos) {
    const validas = ordenes.filter((o) => cierre.has(o));
    if (!validas.length) continue;
    unidos++;
    const fecha = fechaArgentina(e.date);
    for (const o of validas) {
      const k = `${o}`;
      const previo = ultimoRemito.get(k);
      if (!previo) ultimoRemito.set(k, { producto: e.product_id[0], remito: fecha, cierre: cierre.get(o)!, qty: e.quantity });
      else {
        if (fecha > previo.remito) previo.remito = fecha;
        previo.qty += e.quantity;
      }
    }
  }

  const porProducto = new Map<number, { dias: number[]; unidades: number }>();
  for (const o of ultimoRemito.values()) {
    const p = porProducto.get(o.producto) ?? { dias: [], unidades: 0 };
    p.dias.push(Math.max(0, dias(o.cierre, o.remito)));
    p.unidades += o.qty;
    porProducto.set(o.producto, p);
  }

  const pids = [...porProducto.keys()];
  const meta = new Map<number, { nombre: string; categ: [number, string] | false }>();
  for (let i = 0; i < pids.length; i += CHUNK) {
    const rows = await searchReadAll<{ id: number; display_name: string; categ_id: [number, string] | false }>({ model: 'product.product', domain: [['id', 'in', pids.slice(i, i + CHUNK)]], fields: ['display_name', 'categ_id'], context: { active_test: false } });
    for (const r of rows) meta.set(r.id, { nombre: r.display_name, categ: r.categ_id });
  }
  const familias = await familiasDeCategorias([...new Set([...meta.values()].flatMap((m) => (m.categ ? [m.categ[0]] : [])))]);
  const kanban = new Set((await getKanbanData().catch(() => null))?.productos.map((p) => p.id) ?? []);

  const productos: ProductoDemora[] = pids.map((id) => {
    const m = meta.get(id);
    const p = porProducto.get(id)!;
    return {
      id,
      nombre: m?.nombre ?? `Producto ${id}`,
      categoria: m?.categ ? m.categ[1].replace(/^All\s*\/\s*/i, '').trim() : 'Sin categoría',
      familia: (m?.categ ? familias.get(m.categ[0]) : undefined) ?? 'otros',
      kanban: kanban.has(id),
      dias: p.dias,
      unidades: p.unidades,
    };
  });
  return { ...vacio, productos, renglones: entregas.length, renglonesUnidos: unidos };
}

export interface ResumenDemora {
  ordenes: number;
  promedio: number | null;
  desvio: number | null;
  unidades: number;
}

/** Promedio y desvío estándar (poblacional) de todas las órdenes de los productos dados. */
export function resumirDemora(productos: Pick<ProductoDemora, 'dias' | 'unidades'>[]): ResumenDemora {
  const todos = productos.flatMap((p) => p.dias);
  if (!todos.length) return { ordenes: 0, promedio: null, desvio: null, unidades: 0 };
  const promedio = todos.reduce((a, d) => a + d, 0) / todos.length;
  const desvio = Math.sqrt(todos.reduce((a, d) => a + (d - promedio) ** 2, 0) / todos.length);
  return { ordenes: todos.length, promedio, desvio, unidades: productos.reduce((a, p) => a + p.unidades, 0) };
}

/** Suma y suma de cuadrados de las demoras de un grupo (política × familia): alcanzan para armar promedio y desvío de cualquier filtro sin volver a Odoo. */
export interface GrupoDemora {
  n: number;
  s: number;
  s2: number;
}

export interface PuntoDemora extends ResumenDemora {
  mes: string;
  /** Clave `kanban|no-kanban:familia`. */
  grupos: Record<string, GrupoDemora>;
}

export function gruposDeDemora(productos: ProductoDemora[]): Record<string, GrupoDemora> {
  const out: Record<string, GrupoDemora> = {};
  for (const p of productos) {
    const g = (out[`${p.kanban ? 'kanban' : 'no-kanban'}:${p.familia}`] ??= { n: 0, s: 0, s2: 0 });
    for (const d of p.dias) {
      g.n++;
      g.s += d;
      g.s2 += d * d;
    }
  }
  return out;
}

/** Evolutivo de los meses del año hasta el mes en curso (de a 3 por vez) y el detalle del mes elegido. */
export async function getDemoraAnio(year: number, mesIdx: number): Promise<{ year: number; mesIdx: number; serie: PuntoDemora[]; detalle: DemoraMes }> {
  const meses: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (m <= mesActual()) meses.push(m);
  }
  const res: DemoraMes[] = [];
  for (let i = 0; i < meses.length; i += 3) res.push(...(await Promise.all(meses.slice(i, i + 3).map(getDemoraMes))));
  const elegido = `${year}-${String(mesIdx + 1).padStart(2, '0')}`;
  return { year, mesIdx, serie: res.map((r) => ({ mes: r.mes, ...resumirDemora(r.productos), grupos: gruposDeDemora(r.productos) })), detalle: res.find((r) => r.mes === elegido) ?? (await getDemoraMes(elegido)) };
}
