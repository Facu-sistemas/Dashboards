// Capa en vivo del "Aviso de quiebre de insumos": para cada insumo de la foto semanal que se cruza con Odoo (por nombre o por
// equivalencia confirmada), trae stock disponible, entrante/saliente/pronosticado, costo y las órdenes de compra todavía pendientes.
// El nivel y la fecha de quiebre se recalculan en el navegador con esto (aviso-quiebre-calc.ts); de la foto solo salen lead time y período de aviso.
// El consumo semanal sale de Odoo (promedio de 180 días); la foto queda de respaldo. Solo lectura (search_read / read_group).
import { readGroup, searchReadAll } from './client';
import { getBaseInsumos, type InsumoBase } from './base-insumos';
import { withTtlCache } from '@/lib/cache';
import { calcularAviso } from '@/lib/aviso-quiebre-calc';
import { getArgentinaTodayIso } from './oee';

export interface OcViva {
  orden: string;
  prov: string;
  /** YYYY-MM-DD (hora Argentina) o null si la OC no tiene fecha prevista. */
  fecha: string | null;
  /** Unidades que faltan recibir. */
  u: number;
}

export interface InsumoVivo {
  productId: number;
  nombre: string;
  como: 'nombre' | 'equivalencia';
  /** Stock a mano, con lo reservado incluido: es el que cierra con el pronosticado de Odoo. */
  aMano: number;
  /** Stock libre (a mano − reservado): con este se calculan la cobertura y la fecha de quiebre. */
  disp: number;
  entrante: number;
  saliente: number;
  pronosticada: number;
  costo: number;
  ocs: OcViva[];
  /** Consumo real por semana: promedio de los últimos 180 días en órdenes de fabricación (unidad del producto). 0 = sin consumo. */
  consSem: number;
  /** Consumo de órdenes de fabricación sin planificar (fecha 2100) todavía pendiente, en la unidad del producto. */
  sinPlanificar: number;
  /** Lead time real: días entre confirmar la orden de compra y recibir (percentil 80 del último año), o null si hay menos de 3 recepciones. */
  leadDias: number | null;
  /** Cantidad de recepciones con las que se calculó `leadDias`. */
  leadN: number;
}

export interface Candidato {
  productId: number;
  nombre: string;
  disponible: number;
  costo: number;
  categoria: string;
}

export interface AvisoVivo {
  /** Clave = SKU tal como viene en la foto. */
  porSku: Record<string, InsumoVivo>;
  resumen: { total: number; porNombre: number; porEquivalencia: number; sinEquivalente: number; pendientes: number };
  /** Solo para editores. */
  equivalencias?: {
    disponible: boolean;
    pendientes: { sku: string; categoria: string; candidatos: Candidato[] }[];
    confirmadas: { sku: string; productId: number; nombre: string | null }[];
  };
  leidoEn: string;
}

export interface EntradaAviso {
  sku: string;
  cat: string;
}

const sinCodigo = (s: string) => s.replace(/^\[[^\]]*\]\s*/, '').trim().toUpperCase();
const plano = (s: string) => sinCodigo(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();

function indexar(insumos: InsumoBase[]) {
  const porClave = (f: (n: string) => string) => {
    const m = new Map<string, InsumoBase[]>();
    for (const i of insumos) {
      const k = f(i.nombre);
      m.set(k, [...(m.get(k) ?? []), i]);
    }
    return m;
  };
  const exacto = porClave((n) => n), sc = porClave(sinCodigo), pl = porClave(plano);
  const unico = (m: Map<string, InsumoBase[]>, k: string) => {
    const l = m.get(k);
    return l && l.length === 1 ? l[0] : undefined;
  };
  return (sku: string) => unico(exacto, sku) ?? unico(sc, sinCodigo(sku)) ?? unico(pl, plano(sku));
}

const tokens = (s: string) => new Set(plano(s).split(' ').filter(Boolean));
const parecido = (a: Set<string>, b: Set<string>) => {
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i || 1);
};

type Linea = { order_id: [number, string]; product_id: [number, string]; product_qty: number; qty_received: number; date_planned: string | false; partner_id: [number, string] | false };

const aFechaAr = (s: string | false) => {
  if (!s) return null;
  const d = new Date(s.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export async function ocsPendientes(ids: number[]): Promise<Map<number, OcViva[]>> {
  return withTtlCache('aviso-quiebre-ocs:' + ids.slice().sort((a, b) => a - b).join(','), 5 * 60 * 1000, async () => {
    const lineas: Linea[] = [];
    for (let i = 0; i < ids.length; i += 300) {
      lineas.push(
        ...(await searchReadAll<Linea>({
          model: 'purchase.order.line',
          domain: [['order_id.state', 'in', ['purchase', 'done']], ['product_id', 'in', ids.slice(i, i + 300)]],
          fields: ['order_id', 'product_id', 'product_qty', 'qty_received', 'date_planned', 'partner_id'],
        }))
      );
    }
    const ocs = new Map<number, OcViva[]>();
    for (const l of lineas) {
      const falta = l.product_qty - l.qty_received;
      if (falta <= 1e-6) continue;
      const lista = ocs.get(l.product_id[0]) ?? [];
      lista.push({ orden: l.order_id[1], prov: l.partner_id ? l.partner_id[1] : '', fecha: aFechaAr(l.date_planned), u: r2(falta) });
      ocs.set(l.product_id[0], lista);
    }
    for (const l of ocs.values()) l.sort((a, b) => (a.fecha ?? '').localeCompare(b.fecha ?? ''));
    return ocs;
  });
}

export const DIAS_CONSUMO = 180;
const MIN_RECEPCIONES_LEAD = 3;

/**
 * Lead time real por producto: para cada línea de orden de compra confirmada en el último año, días entre la confirmación
 * de la orden y la primera recepción (remito de entrada validado). Se toma el percentil 80 (criterio prudente: 8 de cada 10
 * compras llegaron en ese plazo o antes). El "plazo de entrega" de la ficha del proveedor no se usa: está cargado en 0 o 1 día.
 */
export async function leadTimes(ids: number[]): Promise<Map<number, { dias: number; n: number }>> {
  return withTtlCache('aviso-quiebre-lead:' + ids.slice().sort((a, b) => a - b).join(','), 60 * 60 * 1000, async () => {
    type L = { id: number; product_id: [number, string]; order_id: [number, string] };
    const desde = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const lineas: L[] = [];
    for (let i = 0; i < ids.length; i += 300) {
      lineas.push(...(await searchReadAll<L>({
        model: 'purchase.order.line',
        domain: [['product_id', 'in', ids.slice(i, i + 300)], ['order_id.state', 'in', ['purchase', 'done']], ['order_id.date_approve', '>=', desde]],
        fields: ['product_id', 'order_id'],
      })));
    }
    const ordenIds = [...new Set(lineas.map((l) => l.order_id[0]))];
    const aprobada = new Map<number, string>();
    for (let i = 0; i < ordenIds.length; i += 300) {
      const os = await searchReadAll<{ id: number; date_approve: string | false }>({ model: 'purchase.order', domain: [['id', 'in', ordenIds.slice(i, i + 300)]], fields: ['date_approve'] });
      for (const o of os) if (o.date_approve) aprobada.set(o.id, o.date_approve);
    }
    const primera = new Map<number, string>();
    const lineaIds = lineas.map((l) => l.id);
    for (let i = 0; i < lineaIds.length; i += 300) {
      const ms = await searchReadAll<{ purchase_line_id: [number, string]; date: string }>({
        model: 'stock.move',
        domain: [['purchase_line_id', 'in', lineaIds.slice(i, i + 300)], ['state', '=', 'done'], ['picking_code', '=', 'incoming']],
        fields: ['purchase_line_id', 'date'],
      });
      for (const m of ms) {
        const k = m.purchase_line_id[0];
        if (!primera.has(k) || m.date < primera.get(k)!) primera.set(k, m.date);
      }
    }
    const t = (x: string) => Date.parse(x.replace(' ', 'T') + 'Z');
    const dias = new Map<number, number[]>();
    for (const l of lineas) {
      const r = primera.get(l.id), a = aprobada.get(l.order_id[0]);
      if (!r || !a) continue;
      const d = Math.max(0, Math.round((t(r) - t(a)) / 864e5));
      dias.set(l.product_id[0], [...(dias.get(l.product_id[0]) ?? []), d]);
    }
    const out = new Map<number, { dias: number; n: number }>();
    for (const [pid, v] of dias) {
      if (v.length < MIN_RECEPCIONES_LEAD) continue;
      const s = v.slice().sort((a, b) => a - b);
      out.set(pid, { dias: s[Math.min(s.length - 1, Math.floor(s.length * 0.8))]!, n: s.length });
    }
    return out;
  });
}
const ESTADOS_ABIERTOS = ['confirmed', 'assigned', 'partially_available', 'waiting'];

/** Consumo en órdenes de fabricación por producto: histórico (hechos de los últimos 180 días) y pendiente sin planificar (fecha 2100). */
export async function consumos(ids: number[]): Promise<{ hist: Map<number, number>; sinPlan: Map<number, number> }> {
  return withTtlCache('aviso-quiebre-consumos:' + ids.slice().sort((a, b) => a - b).join(','), 30 * 60 * 1000, async () => {
    const desde = new Date(Date.now() - DIAS_CONSUMO * 864e5).toISOString().slice(0, 10);
    const grupo = async (dominio: unknown[]) => {
      const m = new Map<number, number>();
      for (let i = 0; i < ids.length; i += 300) {
        const r = await readGroup({
          model: 'stock.move',
          domain: [['product_id', 'in', ids.slice(i, i + 300)], ['raw_material_production_id', '!=', false], ...dominio] as never,
          fields: ['product_qty:sum'],
          groupBy: ['product_id'],
          lazy: false,
        });
        for (const g of r) {
          const pid = (g.product_id as [number, string] | false) ? (g.product_id as [number, string])[0] : 0;
          if (pid) m.set(pid, Number(g.product_qty ?? 0));
        }
      }
      return m;
    };
    const [hist, sinPlan] = await Promise.all([
      grupo([['state', '=', 'done'], ['date', '>=', desde]]),
      grupo([['state', 'in', ESTADOS_ABIERTOS], ['date', '>=', '2099-01-01']]),
    ]);
    return { hist, sinPlan };
  });
}

export async function getAvisoQuiebreVivo(
  entradas: EntradaAviso[],
  op: { equivalencias?: Map<string, number>; equivalenciasDisponibles?: boolean; paraEditar?: boolean } = {}
): Promise<AvisoVivo> {
  const { insumos, leidoEn: leidoBase } = await getBaseInsumos();
  const porId = new Map(insumos.map((i) => [i.productId, i]));
  const porNombre = indexar(insumos);
  const eq = op.equivalencias ?? new Map<string, number>();

  const cruce = new Map<string, { i: InsumoBase; como: 'nombre' | 'equivalencia' }>();
  let sinEquivalente = 0;
  const pendientesSku: EntradaAviso[] = [];
  for (const e of entradas) {
    const c = eq.get(e.sku);
    if (c !== undefined) {
      const i = c > 0 ? porId.get(c) : undefined;
      if (i) cruce.set(e.sku, { i, como: 'equivalencia' });
      else sinEquivalente++; // 0 = confirmado "ya no existe" (o el producto confirmado ya no está en la base)
      continue;
    }
    const i = porNombre(e.sku);
    if (i) cruce.set(e.sku, { i, como: 'nombre' });
    else pendientesSku.push(e);
  }

  const idsCruzados = [...new Set([...cruce.values()].map((c) => c.i.productId))];
  const ocs = await ocsPendientes(idsCruzados);
  // Si la lectura de consumos falla, el aviso sigue con el consumo de la foto.
  const cons = await consumos(idsCruzados).catch(() => null);
  const lead = await leadTimes(idsCruzados).catch(() => null);
  const porSku: Record<string, InsumoVivo> = {};
  for (const [sku, { i, como }] of cruce) {
    porSku[sku] = {
      productId: i.productId, nombre: i.nombre, como,
      aMano: r2(i.aMano), disp: r2(i.disponible), entrante: r2(i.entrante), saliente: r2(i.saliente), pronosticada: r2(i.pronosticada), costo: i.costo,
      ocs: ocs.get(i.productId) ?? [],
      consSem: cons ? r2(((cons.hist.get(i.productId) ?? 0) / DIAS_CONSUMO) * 7) : 0,
      sinPlanificar: cons ? r2(cons.sinPlan.get(i.productId) ?? 0) : 0,
      leadDias: lead?.get(i.productId)?.dias ?? null,
      leadN: lead?.get(i.productId)?.n ?? 0,
    };
  }
  const vals = [...cruce.values()];
  const out: AvisoVivo = {
    porSku,
    resumen: {
      total: entradas.length,
      porNombre: vals.filter((v) => v.como === 'nombre').length,
      porEquivalencia: vals.filter((v) => v.como === 'equivalencia').length,
      sinEquivalente,
      pendientes: pendientesSku.length,
    },
    leidoEn: leidoBase,
  };

  if (op.paraEditar) {
    const pendientes = pendientesSku.map(({ sku, cat }) => {
      const t = tokens(sku);
      const candidatos = insumos
        .map((i) => ({ i, p: parecido(t, tokens(i.nombre)) + (cat && plano(i.categoria).endsWith(plano(cat)) ? 0.1 : 0) }))
        .filter((x) => x.p >= 0.25)
        .sort((a, b) => b.p - a.p)
        .slice(0, 6)
        .map(({ i }) => ({ productId: i.productId, nombre: i.nombre, disponible: r2(i.disponible), costo: i.costo, categoria: i.categoria }));
      return { sku, categoria: cat, candidatos };
    });
    const skus = new Set(entradas.map((e) => e.sku));
    const confirmadas = [...eq.entries()]
      .filter(([sku]) => skus.has(sku))
      .map(([sku, productId]) => ({ sku, productId, nombre: productId > 0 ? porId.get(productId)?.nombre ?? null : null }));
    out.equivalencias = { disponible: op.equivalenciasDisponibles !== false, pendientes, confirmadas };
  }
  return out;
}

// ---- Lista dinámica del aviso (reemplaza la foto semanal) ----

/** Parámetros del aviso: período de aviso por origen (fijo, es un objetivo) y lead time de respaldo cuando hay menos de 3 recepciones. */
export const VENTANAS_AVISO: Record<string, number> = { Local: 28, Brasil: 56, China: 120, Otro: 56 };
export const LEAD_RESPALDO: Record<string, number> = { Local: 14, Brasil: 40, China: 90, Otro: 40 };

const origenDe = (pais: string | undefined) => {
  const p = (pais ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!p || p.includes('argentina')) return 'Local';
  if (p.includes('brasil') || p.includes('brazil')) return 'Brasil';
  if (p.includes('china')) return 'China';
  return 'Otro';
};

export interface AlertaDinamica {
  sku: string; cat: string; lin: string; ori: string; resp: string; abc: string; prov: string; nivel: string;
  quiebre: string; quiebre_sin_atrasos: string; quiebre_con_atrasos: string; bajo_seg: string; repone: string | null;
  disp: number; cons_sem: number; cob_dias: number | null; lead_dias: number; compra_llega: string; emitir_antes: string | null;
  atrasado: unknown[]; proximas: unknown[]; unidad: string; costo: number;
}

/**
 * Estado del aviso armado solo con Odoo: todo insumo de Materia Prima activo con consumo en los últimos 180 días, con su origen (país del
 * proveedor), clase ABC (por consumo en $), lead time real y nivel de aviso calculado hoy. Los períodos de aviso son parámetros fijos.
 */
export async function getEstadoAvisoDinamico(): Promise<{ version: string; ventanas: Record<string, number>; alertas: AlertaDinamica[] }> {
  const { insumos } = await getBaseInsumos();
  const activos = insumos.filter((i) => i.activo);
  const ids = activos.map((i) => i.productId);
  const [cons, lead, ocs] = await Promise.all([consumos(ids), leadTimes(ids).catch(() => new Map<number, { dias: number; n: number }>()), ocsPendientes(ids)]);
  const hoy = getArgentinaTodayIso();
  const conConsumo = activos.filter((i) => (cons.hist.get(i.productId) ?? 0) > 0);
  // ABC por consumo en pesos: A = hasta el 80% acumulado, B = hasta el 95%, C = el resto.
  const pesos = conConsumo.map((i) => ({ i, v: (cons.hist.get(i.productId) ?? 0) * i.costo })).sort((a, b) => b.v - a.v);
  const total = pesos.reduce((a, x) => a + x.v, 0) || 1;
  const abc = new Map<number, string>();
  let acum = 0;
  for (const x of pesos) {
    const antes = acum / total;
    acum += x.v;
    abc.set(x.i.productId, antes < 0.8 ? 'A' : antes < 0.95 ? 'B' : 'C');
  }
  const alertas: AlertaDinamica[] = [];
  for (const i of conConsumo) {
    const ori = origenDe(i.proveedores[0]?.pais);
    const l = lead.get(i.productId);
    const leadDias = l && l.n >= MIN_RECEPCIONES_LEAD ? l.dias : LEAD_RESPALDO[ori]!;
    const consSem = r2(((cons.hist.get(i.productId) ?? 0) / DIAS_CONSUMO) * 7);
    const o = ocs.get(i.productId) ?? [];
    const r = calcularAviso({ hoy, stock: i.disponible, consSem, leadDias, ventanaDias: VENTANAS_AVISO[ori]!, ocs: o });
    if (!r.nivel) continue;
    alertas.push({
      sku: i.nombre, cat: i.categoria.split(' / ').pop() ?? '', lin: '', ori, resp: '', abc: abc.get(i.productId) ?? 'C',
      prov: i.proveedores[0]?.nombre ?? '(sin proveedor en Odoo)', nivel: r.nivel, quiebre: r.quiebre ?? hoy,
      quiebre_sin_atrasos: r.quiebreSinAtrasos ?? '', quiebre_con_atrasos: r.quiebreConAtrasos ?? '', bajo_seg: r.quiebre ?? hoy, repone: r.repone,
      disp: r2(i.disponible), cons_sem: consSem, cob_dias: r.cobDias, lead_dias: leadDias, compra_llega: r.compraLlega, emitir_antes: r.emitirAntes,
      atrasado: r.atrasadas, proximas: r.proximas, unidad: '', costo: i.costo,
    });
  }
  // La clave de la gestión compartida conserva la versión que ya tenía marcas cargadas.
  return { version: '2026-11-16', ventanas: VENTANAS_AVISO, alertas };
}
