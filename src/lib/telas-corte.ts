import type { CorteTela } from './telas-corte-semilla';

/**
 * Cruce entre los cortes de tela que hay en stock y las líneas de venta de Odoo.
 * Una línea cruza con un corte cuando su descripción («MODELO - TELA», a veces seguida de las patas: « - FLM 37-170(NATURAL)») empieza con el
 * nombre del producto de la lista. Se compara sin tildes, sin mayúsculas y con los espacios juntos.
 */

/** Línea de venta de Odoo que se trae para el cruce. */
export interface LineaVenta {
  id: number;
  orden: string;
  cliente: string;
  /** Descripción de la línea, tal cual está en el pedido. */
  descripcion: string;
  /** Nombre interno del producto. */
  producto: string;
  pedido: number;
  entregado: number;
  /** draft = cotización · sale = pedido confirmado. */
  estado: 'draft' | 'sale';
  /** Cuándo entró al sistema (UTC, AAAA-MM-DD HH:MM:SS). */
  creada: string;
  /** Fecha planificada de la orden de fabricación de esta línea (la más próxima si hay varias), AAAA-MM-DD. null = todavía no hay orden de fabricación. */
  planificada: string | null;
  /** La orden de fabricación existe pero está «sin planificar»: Odoo la deja con fecha 01/01/2100. */
  sinPlanificar: boolean;
  /** Órdenes de fabricación de esta línea (referencias). */
  ordenes: string[];
}

/** Fecha con que el módulo de planificación marca lo que todavía no se programó. */
export const SIN_PLANIFICAR = '2100-01-01';

/** Todavía se está a tiempo de no cortar: no hay orden de fabricación o está sin planificar (2100). Con fecha real el corte ya está programado. */
export const aTiempo = (l: LineaVenta): boolean => l.planificada === null || l.sinPlanificar;

/** Qué se hizo con una línea: usó el corte que había (se descontó del stock) o se decidió cortar de nuevo. */
export interface Gestion {
  accion: 'usado' | 'descartado';
  /** Cortes que se descontaron (solo si fue «usado»). */
  qty: number;
  /** A qué corte se descontó. */
  corte: string;
  por: string;
  en: string;
}

export interface EstadoTelas {
  cortes: CorteTela[];
  gestion: Record<string, Gestion>;
}

export function normNombre(s: string): string {
  return s
    .split('\n')[0]!
    .replace(/^\s*\[[^\]]*\]\s*/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function cruza(nombre: string, base: string): boolean {
  return nombre === base || nombre.startsWith(`${base} - `);
}

/** El corte (si hay) que corresponde a una línea. Si dos cortes sirven, gana el nombre más largo (el más específico). */
export function corteDeLinea(l: LineaVenta, bases: { id: string; base: string }[]): string | null {
  const d = normNombre(l.descripcion);
  const p = normNombre(l.producto);
  let mejor: { id: string; len: number } | null = null;
  for (const b of bases) if ((cruza(d, b.base) || cruza(p, b.base)) && (!mejor || b.base.length > mejor.len)) mejor = { id: b.id, len: b.base.length };
  return mejor?.id ?? null;
}

export type Resultado = 'cubierto' | 'parcial' | 'quiebre';

export interface Cruce {
  linea: LineaVenta;
  corte: CorteTela;
  /** Lo que falta entregar de esta línea. */
  pendiente: number;
  /** Cortes que hay hoy en stock del producto. */
  enStock: number;
  /** Demanda pendiente de todas las líneas del mismo producto, de la más vieja a la más nueva, hasta esta línea inclusive. */
  acumulada: number;
  resultado: Resultado;
  /** Cuántos cortes de este pedido cubre el stock (0 a pendiente). */
  cubre: number;
  /** La línea entró después de la última vez que se miró esta pantalla. */
  nueva: boolean;
  gestion: Gestion | null;
}

/**
 * Cruza las líneas con los cortes. La demanda de un mismo producto se reparte por orden de llegada: el stock cubre primero a la línea más
 * vieja y lo que sobra a la siguiente. Una línea ya gestionada (usó el corte o se decidió cortar de nuevo) no vuelve a consumir stock.
 */
export function cruzar(estado: EstadoTelas, lineas: LineaVenta[], visto: string | null): Cruce[] {
  const bases = estado.cortes.map((c) => ({ id: c.id, base: normNombre(c.producto) }));
  const porId = new Map(estado.cortes.map((c) => [c.id, c]));
  const orden = [...lineas].sort((a, b) => a.creada.localeCompare(b.creada) || a.id - b.id);
  const acum = new Map<string, number>();
  const out: Cruce[] = [];
  for (const l of orden) {
    const id = corteDeLinea(l, bases);
    if (!id) continue;
    const corte = porId.get(id)!;
    const g = estado.gestion[String(l.id)] ?? null;
    const pendiente = Math.max(0, l.pedido - l.entregado);
    if (!pendiente && !g) continue;
    // lo ya descontado del stock no se cuenta otra vez como demanda
    const cuenta = g ? 0 : pendiente;
    const antes = acum.get(id) ?? 0;
    const acumulada = antes + cuenta;
    acum.set(id, acumulada);
    const libre = Math.max(0, corte.cantidad - antes);
    const cubre = g ? 0 : Math.min(pendiente, libre);
    out.push({
      linea: l,
      corte,
      pendiente,
      enStock: corte.cantidad,
      acumulada,
      cubre,
      resultado: g ? 'cubierto' : cubre >= pendiente ? 'cubierto' : cubre > 0 ? 'parcial' : 'quiebre',
      nueva: visto !== null && l.creada > visto,
      gestion: g,
    });
  }
  return out.sort((a, b) => b.linea.creada.localeCompare(a.linea.creada));
}

export interface Aviso {
  nivel: 'quiebre' | 'cubierto' | 'ultimo';
  texto: string;
}

/** Avisos de arriba de la pantalla, solo de lo que todavía no se gestionó. */
export function avisos(cruces: Cruce[]): Aviso[] {
  const pend = cruces.filter((c) => !c.gestion);
  const out: Aviso[] = [];
  const porCorte = new Map<string, Cruce[]>();
  for (const c of pend) porCorte.set(c.corte.id, [...(porCorte.get(c.corte.id) ?? []), c]);
  for (const cs of porCorte.values()) {
    const corte = cs[0]!.corte;
    const demanda = cs.reduce((a, c) => a + c.pendiente, 0);
    const ordenes = [...new Set(cs.map((c) => c.linea.orden))].join(', ');
    if (demanda > corte.cantidad) {
      out.push({
        nivel: 'quiebre',
        texto: corte.cantidad
          ? `QUIEBRE · ${corte.producto}: hay ${corte.cantidad} corte${corte.cantidad === 1 ? '' : 's'} en stock y los pedidos (${ordenes}) piden ${demanda}. Hay que cortar ${demanda - corte.cantidad}.`
          : `QUIEBRE · ${corte.producto}: no queda corte en stock y los pedidos (${ordenes}) piden ${demanda}. Hay que cortar.`,
      });
    } else {
      out.push({
        nivel: demanda === corte.cantidad ? 'ultimo' : 'cubierto',
        texto: `NO CORTAR · ${corte.producto}: ${ordenes} ${cs.length === 1 ? 'pide' : 'piden'} ${demanda} y hay ${corte.cantidad} corte${corte.cantidad === 1 ? '' : 's'} en stock.${demanda === corte.cantidad ? ' Es el último: después de usarlo se agota.' : ''}`,
      });
    }
  }
  const peso = { quiebre: 0, ultimo: 1, cubierto: 2 } as const;
  return out.sort((a, b) => peso[a.nivel] - peso[b.nivel]);
}
