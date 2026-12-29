/**
 * Logística > Planificador de cargas: motor de la propuesta (lógica pura, sin Odoo; corre igual en el servidor, en el navegador y en los tests).
 *
 * El stock físico y las OP con fecha se tratan como una bolsa común por variante exacta y se reparten entre los pedidos pendientes. Es una
 * asignación VIRTUAL: no mira ni toca las reservas de Odoo, y no distingue Kanban de No Kanban.
 *  - FIFO estricto: cada variante va al pedido más antiguo; con lo asignado se arman camiones por zona. Se eligen primero las zonas con el pedido más viejo.
 *  - Consolidado: misma mercadería y misma demanda, pero para cada camión se prueba darle a cada zona todo lo que haya y se elige la que más llena.
 *    Es una heurística (no una optimización global): puede postergar pedidos viejos, y por eso siempre se compara contra el FIFO.
 * Lo que sube a un camión se descuenta y no vuelve a estar disponible en los días siguientes.
 * Día 0 = hoy, solo con stock físico. Día N = además, las OP planificadas hasta ese día inclusive (disponibilidad al cierre).
 */

export type Escenario = 'fifo' | 'consolidado';

export interface LineaPlan {
  /** Id de la línea de venta. */
  id: number;
  pedido: string;
  remitos: string[];
  clienteId: number;
  cliente: string;
  ciudad: string;
  zona: string;
  region: string;
  /** Km tope de la banda de flete de la región (LOG 03); null = región sin banda. */
  kmBanda: number | null;
  productoId: number;
  producto: string;
  categoria: string;
  /** Fecha y hora de confirmación del pedido (UTC). */
  fecha: string;
  /** Fecha de entrega pactada en el pedido, si tiene. */
  pactada: string | null;
  pendiente: number;
  vol: number;
  /** Precio unitario con descuento, sin recargo ni IVA; null = sin precio. */
  precio: number | null;
  /** Recargo de flete por unidad, sin IVA. */
  recargo: number;
  /** Unidades ya facturadas y todavía no entregadas. */
  prefacturado: number;
}

export interface OpPlan {
  nombre: string;
  productoId: number;
  producto: string;
  cantidad: number;
  /** Fecha planificada; null = sin planificar (incluye el 01/01/2100). */
  fecha: string | null;
  /** Odoo tiene todos los componentes reservados. */
  componentes: boolean;
}

export interface DatosPlan {
  hoy: string;
  /** Hoy + los días hábiles siguientes. */
  dias: string[];
  lineas: LineaPlan[];
  /** Stock físico apto por variante, ya descontado lo que está en cargas registradas. */
  stock: Record<number, number>;
  ops: OpPlan[];
  /** $/km de referencia (Benetti) de LOG 03; null si no hay tarifa vigente. */
  tarifaIdeal: number | null;
}

export interface ParametrosPlan {
  escenario: Escenario;
  /** m³ mínimos para proponer un camión. */
  objetivo: number;
  /** m³ que no se pueden superar. */
  maximo: number;
  /** Tope de camiones de cada día de `dias`. */
  cupos: number[];
  /** Contar las OP futuras; false = solo stock físico. */
  usarOp: boolean;
  /** Zona que el consolidado atiende primero. */
  prioridad?: string;
}

/** De dónde sale una parte de lo asignado: `op` null = stock físico. */
export interface Parte {
  op: string | null;
  fecha: string | null;
  cantidad: number;
}
export interface Item {
  linea: LineaPlan;
  cantidad: number;
  partes: Parte[];
}
export interface ItemCamion extends Item {
  /** Unidades de este ítem que ya estaban facturadas (no son facturación nueva). */
  yaFacturadas: number;
}
export interface Camion {
  id: string;
  dia: string;
  zona: string;
  m3: number;
  items: ItemCamion[];
}
export interface ZonaDia {
  zona: string;
  /** m³ con cobertura acumulada al cierre de cada día, sin descontar camiones. */
  acumulado: number[];
  pendiente: number;
}
export interface Plan {
  camiones: Camion[];
}

const EPS = 1e-9;
/** Capacidad normativa de LOG 03: no cambia aunque el objetivo del planificador sea otro. */
const M3_IDEAL = 95;
const suma = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
export const m3De = (items: Item[]) => suma(items, (i) => i.cantidad * i.linea.vol);
const porAntiguedad = (a: LineaPlan, b: LineaPlan) => a.fecha.localeCompare(b.fecha) || a.id - b.id;

type Lotes = Map<number, Parte[]>;
/** Lotes disponibles por variante: primero lo físico y después las OP por fecha. Las OP vencidas o sin planificar no entran. */
function armarLotes(d: DatosPlan, hasta: string, usarOp: boolean): Lotes {
  const l: Lotes = new Map();
  for (const [id, q] of Object.entries(d.stock)) if (q > 0) l.set(Number(id), [{ op: null, fecha: null, cantidad: q }]);
  // Hoy (primer día) solo cuenta lo que ya está en el depósito.
  if (!usarOp || hasta <= d.hoy) return l;
  const futuras = d.ops.filter((o) => o.fecha && o.fecha >= d.hoy && o.fecha <= hasta && o.cantidad > 0).sort((a, b) => a.fecha!.localeCompare(b.fecha!) || a.nombre.localeCompare(b.nombre));
  for (const o of futuras) {
    const x = l.get(o.productoId) ?? [];
    x.push({ op: o.nombre, fecha: o.fecha, cantidad: o.cantidad });
    l.set(o.productoId, x);
  }
  return l;
}

/** Reparte los lotes entre las líneas en el orden recibido. No modifica nada. */
function asignar(lineas: LineaPlan[], pendiente: Map<number, number>, lotes: Lotes): Item[] {
  const usado = new Map<Parte, number>();
  const out: Item[] = [];
  for (const linea of lineas) {
    let falta = pendiente.get(linea.id) ?? 0;
    const partes: Parte[] = [];
    for (const lote of lotes.get(linea.productoId) ?? []) {
      if (falta <= EPS) break;
      const q = Math.min(falta, lote.cantidad - (usado.get(lote) ?? 0));
      if (q <= EPS) continue;
      usado.set(lote, (usado.get(lote) ?? 0) + q);
      partes.push({ ...lote, cantidad: q });
      falta -= q;
    }
    if (partes.length) out.push({ linea, partes, cantidad: suma(partes, (p) => p.cantidad) });
  }
  return out;
}

/** Primeras `n` unidades de un ítem (toma antes lo físico que lo que depende de una OP). */
function recortar(it: Item, n: number): Item {
  const partes: Parte[] = [];
  let falta = n;
  for (const p of it.partes) {
    if (falta <= EPS) break;
    const q = Math.min(falta, p.cantidad);
    partes.push({ ...p, cantidad: q });
    falta -= q;
  }
  return { linea: it.linea, partes, cantidad: n };
}

/** Llena un camión en el orden recibido, por unidades enteras, sin pasar el máximo; lo que no entra se saltea. */
export function llenar(items: Item[], maximo: number): Item[] {
  let libre = maximo;
  const out: Item[] = [];
  for (const it of items) {
    const n = Math.min(Math.floor(it.cantidad + EPS), Math.floor(libre / it.linea.vol + 1e-6));
    if (n < 1) continue;
    out.push(recortar(it, n));
    libre -= n * it.linea.vol;
  }
  return out;
}

function porZona(items: Item[]): Map<string, Item[]> {
  const m = new Map<string, Item[]>();
  for (const i of items) (m.get(i.linea.zona) ?? m.set(i.linea.zona, []).get(i.linea.zona)!).push(i);
  return m;
}

export function planificar(d: DatosPlan, p: ParametrosPlan): Plan {
  const lineas = d.lineas.filter((l) => l.pendiente > 0 && l.vol > 0).sort(porAntiguedad);
  const pendiente = new Map(lineas.map((l) => [l.id, l.pendiente]));
  const prefact = new Map(lineas.map((l) => [l.id, l.prefacturado]));
  /** Lo que ya se llevaron los camiones, por lote (variante + OP). */
  const consumido = new Map<string, number>();
  const claveLote = (prod: number, op: string | null) => `${prod}|${op ?? ''}`;
  const zonas = [...new Set(lineas.map((l) => l.zona))];
  const camiones: Camion[] = [];

  d.dias.forEach((dia, iDia) => {
    const lotes = armarLotes(d, dia, p.usarOp);
    for (const [prod, ls] of lotes) for (const l of ls) l.cantidad = Math.max(0, l.cantidad - (consumido.get(claveLote(prod, l.op)) ?? 0));
    for (let n = 1; n <= (p.cupos[iDia] ?? 0); n++) {
      const reparto = p.escenario === 'fifo' ? porZona(asignar(lineas, pendiente, lotes)) : null;
      const candidatos = zonas
        .map((zona) => {
          const items = llenar(reparto ? (reparto.get(zona) ?? []) : asignar(lineas.filter((l) => l.zona === zona), pendiente, lotes), p.maximo);
          return { zona, items, m3: m3De(items) };
        })
        .filter((c) => c.m3 >= p.objetivo - 1e-6);
      if (!candidatos.length) break;
      candidatos.sort((a, b) => {
        if (p.escenario === 'consolidado') {
          const pr = Number(b.zona === p.prioridad) - Number(a.zona === p.prioridad);
          // Diferencias de menos de 1 m³ no justifican saltear al pedido más viejo.
          const lleno = Math.floor(b.m3) - Math.floor(a.m3);
          if (pr || lleno) return pr || lleno;
        }
        return porAntiguedad(a.items[0]!.linea, b.items[0]!.linea) || a.zona.localeCompare(b.zona);
      });
      const elegido = candidatos[0]!;
      const items = elegido.items.map((it): ItemCamion => {
        const id = it.linea.id;
        pendiente.set(id, pendiente.get(id)! - it.cantidad);
        const yaFacturadas = Math.min(it.cantidad, prefact.get(id)!);
        prefact.set(id, prefact.get(id)! - yaFacturadas);
        for (const parte of it.partes) {
          const k = claveLote(it.linea.productoId, parte.op);
          consumido.set(k, (consumido.get(k) ?? 0) + parte.cantidad);
          lotes.get(it.linea.productoId)!.find((l) => l.op === parte.op)!.cantidad -= parte.cantidad;
        }
        return { ...it, yaFacturadas };
      });
      camiones.push({ id: `${p.escenario === 'fifo' ? 'F' : 'C'}-${dia.slice(8, 10)}-${n}`, dia, zona: elegido.zona, m3: elegido.m3, items });
    }
  });
  return { camiones };
}

/** Cobertura FIFO acumulada por zona al cierre de cada día, SIN descontar camiones: es disponibilidad, no lo que se carga cada día. */
export function proyeccionPorZona(d: DatosPlan, usarOp = true): ZonaDia[] {
  const lineas = [...d.lineas].sort(porAntiguedad);
  const pend = new Map(lineas.map((l) => [l.id, l.pendiente]));
  const m = new Map<string, ZonaDia>();
  for (const l of lineas) {
    const z = m.get(l.zona) ?? { zona: l.zona, acumulado: d.dias.map(() => 0), pendiente: 0 };
    z.pendiente += l.pendiente * l.vol;
    m.set(l.zona, z);
  }
  d.dias.forEach((dia, i) => {
    for (const it of asignar(lineas, pend, armarLotes(d, dia, usarOp))) m.get(it.linea.zona)!.acumulado[i]! += it.cantidad * it.linea.vol;
  });
  return [...m.values()].sort((a, b) => b.pendiente - a.pendiente);
}

export type RiesgoOp = 'en-horizonte' | 'posterior' | 'vencida' | 'sin-planificar' | 'sin-op';
export interface Faltante {
  productoId: number;
  producto: string;
  /** Unidades sin cobertura al cierre del horizonte. */
  unidades: number;
  m3: number;
  pedidos: number;
  zonas: { zona: string; m3: number }[];
  /** OP abiertas de la variante que no entran en el horizonte. */
  ops: OpPlan[];
  riesgo: RiesgoOp;
}

/** Qué falta fabricar para cubrir la demanda que el horizonte no cubre, ordenado por m³. */
export function faltantes(d: DatosPlan): Faltante[] {
  const fin = d.dias[d.dias.length - 1]!;
  const lineas = [...d.lineas].sort(porAntiguedad);
  const cubierto = new Map(asignar(lineas, new Map(lineas.map((l) => [l.id, l.pendiente])), armarLotes(d, fin, true)).map((i) => [i.linea.id, i.cantidad]));
  const m = new Map<number, { f: Faltante; ped: Set<string>; z: Map<string, number> }>();
  for (const l of lineas) {
    const falta = l.pendiente - (cubierto.get(l.id) ?? 0);
    if (falta <= EPS) continue;
    const x = m.get(l.productoId) ?? { f: { productoId: l.productoId, producto: l.producto, unidades: 0, m3: 0, pedidos: 0, zonas: [], ops: [], riesgo: 'sin-op' as RiesgoOp }, ped: new Set<string>(), z: new Map<string, number>() };
    x.f.unidades += falta;
    x.f.m3 += falta * l.vol;
    x.ped.add(l.pedido);
    x.z.set(l.zona, (x.z.get(l.zona) ?? 0) + falta * l.vol);
    m.set(l.productoId, x);
  }
  return [...m.values()]
    .map(({ f, ped, z }) => {
      const ops = d.ops.filter((o) => o.productoId === f.productoId && !(o.fecha && o.fecha >= d.hoy && o.fecha <= fin)).sort((a, b) => (a.fecha ?? '9').localeCompare(b.fecha ?? '9'));
      const riesgo: RiesgoOp = ops.some((o) => o.fecha && o.fecha < d.hoy) ? 'vencida' : ops.some((o) => o.fecha) ? 'posterior' : ops.length ? 'sin-planificar' : 'sin-op';
      return { ...f, ops, riesgo, pedidos: ped.size, zonas: [...z].map(([zona, m3]) => ({ zona, m3 })).sort((a, b) => b.m3 - a.m3) };
    })
    .sort((a, b) => b.m3 - a.m3);
}

/* ───────────────────────── Economía de la carga (todo sin IVA) ───────────────────────── */

export interface Economia {
  /** Facturación nueva de mercadería, sin recargo. */
  mercaderia: number;
  /** Facturación nueva de recargo de flete. */
  recargo: number;
  total: number;
  /** Valor de todo lo que se despacha, incluido lo ya facturado. */
  valorDespacho: number;
  recargoDespacho: number;
  valorYaFacturado: number;
  /** null = no calculable (falta tarifa o toda la carga está en regiones sin banda). */
  costoIdeal: number | null;
  kmIdeal: number;
  m3SinBanda: number;
  unidadesSinPrecio: number;
}

export function economia(items: ItemCamion[], tarifaIdeal: number | null): Economia {
  const e: Economia = { mercaderia: 0, recargo: 0, total: 0, valorDespacho: 0, recargoDespacho: 0, valorYaFacturado: 0, costoIdeal: null, kmIdeal: 0, m3SinBanda: 0, unidadesSinPrecio: 0 };
  let m3ConBanda = 0;
  for (const { linea: l, cantidad: q, yaFacturadas } of items) {
    const m3 = q * l.vol;
    if (l.kmBanda === null) e.m3SinBanda += m3;
    else {
      m3ConBanda += m3;
      e.kmIdeal += (m3 / M3_IDEAL) * l.kmBanda * 2;
    }
    if (l.precio === null) {
      e.unidadesSinPrecio += q;
      continue;
    }
    const nueva = q - yaFacturadas;
    e.mercaderia += nueva * l.precio;
    e.recargo += nueva * l.recargo;
    e.valorDespacho += q * l.precio;
    e.recargoDespacho += q * l.recargo;
    e.valorYaFacturado += yaFacturadas * l.precio;
  }
  e.total = e.mercaderia + e.recargo;
  if (tarifaIdeal !== null && m3ConBanda > 0) e.costoIdeal = e.kmIdeal * tarifaIdeal;
  return e;
}

/** Separa los ítems en lo que está en el depósito y lo que depende de una OP. Las dos partes suman el camión: no son cargas distintas. */
export function separarPorDisponibilidad(items: ItemCamion[]): { listo: ItemCamion[]; condicionado: ItemCamion[] } {
  const listo: ItemCamion[] = [];
  const condicionado: ItemCamion[] = [];
  for (const it of items) {
    const fis = it.partes.filter((p) => p.op === null);
    const fut = it.partes.filter((p) => p.op !== null);
    const qFis = suma(fis, (p) => p.cantidad);
    const yaFis = Math.min(qFis, it.yaFacturadas);
    if (qFis > 0) listo.push({ linea: it.linea, partes: fis, cantidad: qFis, yaFacturadas: yaFis });
    if (fut.length) condicionado.push({ linea: it.linea, partes: fut, cantidad: suma(fut, (p) => p.cantidad), yaFacturadas: it.yaFacturadas - yaFis });
  }
  return { listo, condicionado };
}

export interface CostoTransporte {
  real: number;
  /** Ideal − real: negativo = el flete sale más caro que el ideal. */
  diferencia: number | null;
  /** Real − recargo cobrado: lo que paga la empresa. Negativo = el recargo cubre de más. */
  absorbido: number;
  pctAbsorbido: number | null;
  pctFlete: number | null;
  indice: number | null;
}
/** null si falta km o tarifa: no se inventa un costo. */
export function costoTransporte(e: Economia, km: number | null, tarifa: number | null, adicionales = 0): CostoTransporte | null {
  if (!km || !tarifa) return null;
  const real = km * tarifa + adicionales;
  const absorbido = real - e.recargoDespacho;
  return {
    real,
    diferencia: e.costoIdeal === null ? null : e.costoIdeal - real,
    absorbido,
    pctAbsorbido: e.valorDespacho > 0 ? (absorbido / e.valorDespacho) * 100 : null,
    pctFlete: e.valorDespacho > 0 ? (real / e.valorDespacho) * 100 : null,
    indice: e.costoIdeal === null || real <= 0 ? null : (e.costoIdeal / real) * 100,
  };
}

/* ───────────────────────── Comparación de escenarios ───────────────────────── */

export interface DiferenciaLinea {
  linea: LineaPlan;
  /** Unidades por día en cada escenario (mismo orden que `dias`). */
  a: number[];
  b: number[];
  efecto: 'adelanta' | 'posterga';
  unidades: number;
}
/** Líneas que salen en distinto momento. Se compara lo acumulado: tener menos unidades despachadas a una fecha = postergada. */
export function compararPlanes(d: DatosPlan, a: Plan, b: Plan): DiferenciaLinea[] {
  const porDia = (p: Plan) => {
    const m = new Map<number, number[]>();
    for (const c of p.camiones) for (const i of c.items) {
      const v = m.get(i.linea.id) ?? d.dias.map(() => 0);
      v[d.dias.indexOf(c.dia)]! += i.cantidad;
      m.set(i.linea.id, v);
    }
    return m;
  };
  const A = porDia(a);
  const B = porDia(b);
  const out: DiferenciaLinea[] = [];
  for (const linea of d.lineas) {
    const x = A.get(linea.id) ?? d.dias.map(() => 0);
    const y = B.get(linea.id) ?? d.dias.map(() => 0);
    let acum = 0;
    let max = 0;
    x.forEach((_, i) => {
      acum += y[i]! - x[i]!;
      if (Math.abs(acum) > Math.abs(max)) max = acum;
    });
    if (Math.abs(max) > EPS) out.push({ linea, a: x, b: y, efecto: max > 0 ? 'adelanta' : 'posterga', unidades: Math.abs(max) });
  }
  return out.sort((p, q) => porAntiguedad(p.linea, q.linea));
}
