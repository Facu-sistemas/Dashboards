// Compras > Resumen: presupuesto de compras contra lo realmente comprado, por categoría. Funciones puras (sin Odoo ni Supabase): también las usa el navegador.
import type { PlanComprasMp } from './plan-compras-mp-tipos';

/** Primer mes con presupuesto de compras aprobado. */
export const PRIMER_MES = '2026-10';

/** Una línea del presupuesto de un mes (un insumo), en $ al precio con el que se presupuestó. */
export interface LineaPresupuesto {
  /** product.product de Odoo; null si el SKU del libro no cruza con ningún producto. */
  id: number | null;
  nombre: string;
  categoria: string;
  reventa: boolean;
  /** Compra nueva y lo que ya estaba pedido (OC) para llegar ese mes. */
  nuevo: number;
  pedido: number;
  /** Precio unitario del presupuesto: con él se valoriza también lo recibido, para que un cambio de costo no parezca más o menos compra. */
  precio: number;
  /** true: nuevo y pedido son lo que se PAGA ese mes (sin IVA) y lo comprado se compara en el mes en que se paga. Desde enero 2027 (Plan). */
  enPago?: boolean;
}

/** Condición de pago de un insumo: lo recibido se reparte en los meses en que se paga. Meses ya redondeados (días ÷ 30). */
export interface CondicionPagoInsumo {
  /** Lead time en meses: el % al emitir la OC se pagó esos meses antes de la llegada. */
  leadMeses: number;
  /** Parte en menos (0 a 1). */
  pctMenos: number;
  /** Parte en más: % al emitir (0 a 1) y meses de pago desde la llegada (negativo = antes). Condición de Frontera Living. */
  mas: { pe: number; mesesPago: number };
  /** Parte en menos: condición de la empresa Presupuesto. */
  menos: { pe: number; mesesPago: number };
}

const sumarMeses = (mes: string, n: number) => {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * Lo recibido llevado al mes en que se paga: cada remito se parte en más y menos (% en menos del proveedor) y cada parte se paga
 * el % al emitir la OC «lead time» meses antes de la llegada y el resto a los meses de pago de su condición. Sin condición, el mismo mes.
 */
export function recepcionesAlMesDePago(recepciones: Recepcion[], condicion: (id: number) => CondicionPagoInsumo | undefined): Recepcion[] {
  const out = new Map<string, Recepcion>();
  const poner = (r: Recepcion, mes: string, u: number) => {
    if (Math.abs(u) < 1e-9) return;
    const k = `${r.id}:${mes}`;
    const x = out.get(k) ?? { ...r, mes, u: 0 };
    x.u += u;
    out.set(k, x);
  };
  for (const r of recepciones) {
    const c = condicion(r.id);
    if (!c) { poner(r, r.mes, r.u); continue; }
    const pm = Math.min(1, Math.max(0, c.pctMenos));
    for (const [parte, fr] of [[c.mas, 1 - pm], [c.menos, pm]] as const) {
      if (fr <= 0) continue;
      const pe = Math.min(1, Math.max(0, parte.pe));
      poner(r, sumarMeses(r.mes, -c.leadMeses), r.u * fr * pe);
      poner(r, sumarMeses(r.mes, parte.mesesPago), r.u * fr * (1 - pe));
    }
  }
  return [...out.values()];
}

/** Lo recibido de proveedores en un mes (neto de devoluciones), en unidades del producto. */
export interface Recepcion {
  id: number;
  nombre: string;
  categoria: string;
  reventa: boolean;
  mes: string;
  u: number;
  /** Costo de hoy en Odoo: se usa si el insumo no estaba en el presupuesto. */
  costo: number;
}

export type OrigenPresupuesto = 'libro' | 'foto' | 'plan' | 'ninguno';

export interface PresupuestoMes {
  origen: OrigenPresupuesto;
  /** Cuándo se guardó la foto (solo origen 'foto'). */
  tomadaEn?: string;
  lineas: LineaPresupuesto[];
}

export interface InsumoResumen {
  nombre: string;
  presupuesto: number;
  real: number;
}
export interface CategoriaResumen extends InsumoResumen {
  insumos: InsumoResumen[];
}
export interface TotalesMes {
  presupuesto: number;
  nuevo: number;
  pedido: number;
  real: number;
  /** real ÷ presupuesto × 100; null si no hay presupuesto. */
  pct: number | null;
  /** Reventa recibida que no se compara porque el presupuesto de ese mes era solo de materia prima. */
  fueraDeAlcance: number;
}

type Libro = {
  meta?: { aprob?: { clave: number; mes: string; cerrado?: boolean }[] };
  cols: string[];
  rows: (string | number)[][];
  cerrados?: { clave: number; mes: string; rows: (string | number)[][] }[];
};

export const nombreCategoria = (categoria: string, reventa: boolean) => (reventa ? `Reventa / ${categoria}` : categoria);

/** El libro de presupuesto MP aprobado en noviembre cubre hasta diciembre 2026. Desde enero 2027 el presupuesto sale del Plan. */
export const usaLibro = (mes: string) => mes < '2027-01';

/** Presupuesto de un mes en el libro (aprobado + entrante comprometido), por insumo. null si el libro no tiene ese mes. */
export function lineasDelLibro(libro: Libro, mes: string, cruzar: (sku: string) => { id: number; categoria: string } | undefined): LineaPresupuesto[] | null {
  const clave = Number(mes.replace('-', ''));
  const armar = (sku: string, cat: string, precio: number, nuevo: number, pedido: number): LineaPresupuesto => {
    const p = cruzar(sku);
    return { id: p?.id ?? null, nombre: sku, categoria: p?.categoria ?? cat, reventa: false, nuevo, pedido, precio };
  };
  const cerrado = libro.cerrados?.find((c) => c.clave === clave);
  // Mes cerrado: el libro guarda el presupuesto ya sumado (aprobado + entrante) en la columna 8 y el costo en la 4.
  if (cerrado) return cerrado.rows.map((r) => armar(String(r[0]), String(r[1]), Number(r[4]) || 0, Number(r[8]) || 0, 0)).filter((l) => l.nuevo > 0);
  const k = (libro.meta?.aprob ?? []).findIndex((a) => a.clave === clave) + 1;
  if (!k) return null;
  const col = (n: string) => libro.cols.indexOf(n);
  const [sku, cat, costo, aprob, entr] = [col('SKU'), col('Categoría'), col('Costo presup'), col(`Aprob $ ${k}`), col(`Entr aprob $ ${k}`)] as [number, number, number, number, number];
  const n = (r: (string | number)[], i: number) => (i >= 0 ? Number(r[i]) || 0 : 0);
  return libro.rows.map((r) => armar(String(r[sku]), String(r[cat]), n(r, costo), n(r, aprob), n(r, entr))).filter((l) => l.nuevo + l.pedido > 0);
}

/** Presupuesto de un mes según el Plan: lo que se paga ese mes por el presupuesto (compra nueva + OC ya emitidas), sin IVA. */
export function lineasDelPlan(plan: Pick<PlanComprasMp, 'meses' | 'filas'>, mes: string): LineaPresupuesto[] | null {
  const i = plan.meses.findIndex((m) => m.mes === mes);
  if (i < 0) return null;
  return plan.filas
    .map((f) => {
      const precio = f.precioPrincipal.precioArs || f.costo;
      // Lo que se paga ese mes por el presupuesto (Presupuesto ($) en más + en menos, sin IVA): OC ya emitidas y compra nueva.
      const total = f.presupuestoPagoSinIva?.[i] ?? 0;
      const pedido = f.presupuestoPagoOcSinIva?.[i] ?? 0;
      return { id: f.productId, nombre: f.nombre, categoria: f.categoria, reventa: f.tipo === 'Reventa', nuevo: Math.max(0, total - pedido), pedido, precio, enPago: true };
    })
    .filter((l) => l.nuevo + l.pedido > 0);
}

/** Cruza el presupuesto de un mes con lo recibido, por categoría e insumo. */
export function cruzarMes(presup: PresupuestoMes, recepciones: Recepcion[]): { totales: TotalesMes; categorias: CategoriaResumen[] } {
  const soloMp = presup.origen === 'libro';
  const cats = new Map<string, Map<string, InsumoResumen>>();
  const insumo = (cat: string, clave: string, nombre: string) => {
    const c = cats.get(cat) ?? new Map<string, InsumoResumen>();
    cats.set(cat, c);
    const i = c.get(clave) ?? { nombre, presupuesto: 0, real: 0 };
    c.set(clave, i);
    return i;
  };
  // Un insumo presupuestado se queda en la categoría del presupuesto aunque después lo cambien de categoría en Odoo.
  const linea = new Map<number, LineaPresupuesto>();
  let nuevo = 0;
  let pedido = 0;
  for (const l of presup.lineas) {
    nuevo += l.nuevo;
    pedido += l.pedido;
    if (l.id != null && !linea.has(l.id)) linea.set(l.id, l);
    insumo(nombreCategoria(l.categoria, l.reventa), l.id != null ? String(l.id) : l.nombre, l.nombre).presupuesto += l.nuevo + l.pedido;
  }
  let real = 0;
  let fueraDeAlcance = 0;
  for (const r of recepciones) {
    const l = linea.get(r.id);
    const pesos = r.u * (l && l.precio > 0 ? l.precio : r.costo);
    if (soloMp && r.reventa && !l) {
      fueraDeAlcance += pesos;
      continue;
    }
    real += pesos;
    insumo(l ? nombreCategoria(l.categoria, l.reventa) : nombreCategoria(r.categoria, r.reventa), String(r.id), l?.nombre ?? r.nombre).real += pesos;
  }
  const categorias = [...cats].map(([nombre, m]) => {
    const insumos = [...m.values()].filter((x) => x.presupuesto || x.real).sort((a, b) => Math.max(b.presupuesto, b.real) - Math.max(a.presupuesto, a.real));
    return { nombre, insumos, presupuesto: insumos.reduce((s, x) => s + x.presupuesto, 0), real: insumos.reduce((s, x) => s + x.real, 0) };
  });
  categorias.sort((a, b) => b.presupuesto - a.presupuesto || b.real - a.real);
  const presupuesto = nuevo + pedido;
  return { totales: { presupuesto, nuevo, pedido, real, pct: presupuesto > 0 ? (real / presupuesto) * 100 : null, fueraDeAlcance }, categorias };
}

export interface MesResumen extends TotalesMes {
  mes: string;
  estado: 'cerrado' | 'en curso' | 'futuro';
  origen: OrigenPresupuesto;
  tomadaEn?: string;
  /** 'pago': presupuesto y comprado en el mes en que se pagan (desde enero 2027); 'llegada': en el mes en que llega (libro). */
  base: 'pago' | 'llegada';
}

export interface ComprasResumen {
  mes: string;
  mesActual: string;
  meses: MesResumen[];
  detalle: MesResumen;
  /** Categorías del mes, con el stock y el inmovilizado de HOY (Compras > Inventario inmovilizado). */
  categorias: (CategoriaResumen & { stock: number; inmovilizado: number })[];
  stock: number;
  inmovilizado: number;
  /** Mes en curso: OC con llegada prevista de hoy a fin de mes. null en los demás. */
  porLlegar: number | null;
  /** false si falta crear la tabla de fotos (docs/presupuesto-compras-fotos.sql). */
  fotosDisponible: boolean;
}
