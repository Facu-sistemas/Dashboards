/**
 * Lógica de la previsualización de Mai («Espumado - previsualización»), pasada a funciones puras sin tocar las reglas:
 * stock = conteo inicial + lo que va moviendo cada día; consumo = colchones + living + ventas; stock ideal que cubre 2 días;
 * plan del espumador con límites 70 / 52 / 15 / 3 por 2 días y kanban completado por prioridad; y el seguimiento de pedidos de block.
 * Todo recibe los datos y el estado como parámetros: la pantalla decide de dónde salen (planilla embebida, hoja de corte en vivo, Odoo).
 */

/** [color, medida, kg por bloque, stock ideal] */
type SkuRaw = [string, string, string, string];

export interface MaiVenta {
  mes: string;
  p: string;
  cli: string;
  q: number;
  kg: number;
  col: string;
  corte: string;
  e: string;
  h: string;
}

export interface MaiCorteDia {
  /** SKU (clave «color|medida» en lo que viene de la hoja, índice en lo embebido) → bloques. */
  s: Record<string, number>;
  /** Lo que la hoja trae pero no se suma (ej. «PLACA STOCK»). */
  no: string[];
  /** Lo que se suma pero conviene revisar. */
  avisos?: string[];
}

export interface MaiDatos {
  sk: SkuRaw[];
  ini: number[];
  days: { d: string; m: number[][]; a: Record<string, number> }[];
  corte: Record<string, MaiCorteDia>;
  ventas: MaiVenta[];
  cli: string[];
  cortes: string[];
}

export interface Sku {
  c: string;
  m: string;
  kg: number;
  ideal: number;
}

/** t: 0 producción · 1 colchones · 2 living · 4 no conforme · 5 conteo físico (3 = venta, que va por «Venta de block»). */
export interface MaiCarga {
  f: string;
  t: number;
  i: number;
  q: number;
}

export interface MaiPedido extends MaiVenta {
  id: string;
  /** Índice de SKU (o '' si el color no se vende en 188 x 276). */
  i: number | '';
  hist: 0 | 1;
  /** Clave del plan (desde+hasta) en el que se mandó a espumar. */
  env: string;
  envf?: string;
  esp: 0 | 1;
  /** Día de corte y retiro. */
  cor: string;
  ret: string;
}

export interface MaiEstado {
  cargas: MaiCarga[];
  ideal: number[] | null;
  agrega: Record<string, number>;
  venta: Record<string, number>;
  kb: Record<string, number>;
  ped2: MaiPedido[] | null;
  enviados: Record<string, string>;
}

export const ESTADO_VACIO: MaiEstado = { cargas: [], ideal: null, agrega: {}, venta: {}, kb: {}, ped2: null, enviados: {} };

/** Fecha en que Mai sacó la planilla: los pedidos con entrega desde ese día se toman como pendientes y los anteriores como historial. */
export const SEMILLA_HOY = '2026-12-22';

export const TIPOS_CARGA = ['Producción', 'Colchones', 'Living', 'Venta', 'No conforme'];

/** Peso del block con cáscara (tabla que usa Euge para declarar en Odoo): solo se venden estos colores, en 188 x 276. */
export const KGV: Record<string, number> = {
  '15 AMARILLO': 95.76,
  '18 GRIS CLARO': 118.8,
  '20 BLANCO (V)': 130.35,
  '26 ROSADO': 165.98,
  '26 GRIS OSCURO': 165.98,
  '24 CELESTE': 157.25,
  '26 SOFT - AZUL HIPER': 165.98,
  '31 LILA (C)': 194.55,
  '28 VERDE (B)': 181.95,
};

/** Colores que van primero en el kanban (P1 a P5). */
export const PRIO = ['AMARILLO', 'ROSADO', 'AZUL', 'NARANJA', 'GRIS OSCURO'];

export const COLORES_HEX: [string, string][] = [
  ['VERDE OSCURO', '#24511a'],
  ['AMARILLO', '#ffe600'],
  ['GRIS CLARO', '#d5d5d5'],
  ['BLANCO', '#ffffff'],
  ['NARANJA', '#ff9800'],
  ['GRIS OSCURO', '#666666'],
  ['ROSADO', '#ee9999'],
  ['AZUL', '#0000ff'],
  ['Celeste', '#9cc3f0'],
  ['CELESTE', '#00eeee'],
  ['VERDE', '#33aa33'],
  ['LILA', '#ee00ff'],
  ['ALTO', '#ffffff'],
];

export function colorHex(c: string): string {
  return (COLORES_HEX.find((x) => c.includes(x[0])) ?? [0, '#ffffff'])[1] as string;
}

/**
 * La planilla de Mai tiene una fila «25 CELESTE 198 x 276» que en la tabla de medidas de la web (y en la hoja de corte) es «24 CELESTE»:
 * misma espuma, mismo peso. Se unifica el nombre para que el corte leído en vivo la encuentre y no quede un color de más.
 */
const RENOMBRAR: Record<string, string> = { '25 CELESTE': '24 CELESTE' };

export function crearSkus(d: MaiDatos): Sku[] {
  return d.sk.map((a) => ({ c: RENOMBRAR[a[0]] ?? a[0], m: a[1], kg: +a[2], ideal: +a[3] }));
}

export const claveSku = (x: { c: string; m: string }) => `${x.c}|${x.m}`;

/** «01/10» → «2026-10-01» (toda la planilla es de 2026). */
const iso = (d: string) => `2026-${d.slice(3)}-${d.slice(0, 2)}`;

export const corta = (x: string) => `${x.slice(8)}/${x.slice(5, 7)}`;

export function sumarDia(f: string, n: number): string {
  const d = new Date(`${f}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Índice de SKU de cada color en 188 x 276 que se vende. */
export function indicesVenta(sk: Sku[]): number[] {
  return sk.map((_, i) => i).filter((i) => sk[i]!.m === '188 x 276' && KGV[sk[i]!.c]);
}

/** Color escrito a mano en la planilla de ventas («AMARILLOS», «GRIS CLARO», «VERDE»…) → índice de SKU. */
export function skuDeVenta(sk: Sku[], texto: string): number | '' {
  const t = texto.toUpperCase();
  const n = ['AMARILLO', 'GRIS OSCURO', 'GRIS', 'BLANCO', 'NARANJA', 'ROSADO', 'AZUL', 'CELESTE', 'VERDE OSCURO', 'VERDE', 'LILA'].find((x) => t.includes(x));
  if (!n) return '';
  const i = indicesVenta(sk).find((k) => sk[k]!.c.toUpperCase().includes(n === 'VERDE' ? 'VERDE (B)' : n));
  return i === undefined ? '' : i;
}

/** Arma el estado inicial de pedidos con el historial de la planilla de ventas. */
export function pedidosIniciales(d: MaiDatos, sk: Sku[]): MaiPedido[] {
  return d.ventas.map((v, n) => ({
    ...v,
    id: `h${n}`,
    i: skuDeVenta(sk, v.col),
    hist: v.e >= SEMILLA_HOY ? 0 : 1,
    env: '',
    esp: 0,
    cor: '',
    ret: '',
  }));
}

/** Los kg de un pedido en curso salen de la tabla de pesos (no de lo escrito en la planilla); lo espumado sin fecha de corte toma la de entrega. */
export function normalizarPedidos(ped: MaiPedido[], sk: Sku[]): MaiPedido[] {
  return ped.map((p) => {
    const n = { ...p };
    const kg = n.i === '' ? undefined : KGV[sk[n.i]?.c ?? ''];
    if (!n.hist && kg !== undefined) n.kg = +(kg * n.q).toFixed(2);
    if (n.esp && !n.cor && n.e) n.cor = n.e;
    return n;
  });
}

export const libre = (p: MaiPedido) => !p.hist && !p.env && !p.esp && !p.ret && p.i !== '';
export const enPlan = (p: MaiPedido, k: string, enviados: Record<string, string>) =>
  !p.hist && p.i !== '' && (p.env === k || (libre(p) && !enviados[k]));

export function estadoPedido(p: MaiPedido): string {
  if (p.ret) return `Retirado ${corta(p.ret)}`;
  if (p.cor) return `En corte · retira ${corta(p.cor)}`;
  if (p.esp) return 'Espumado, sin fecha de entrega';
  if (p.env) return `Enviado a espumar ${corta(p.envf ?? '')}`;
  return 'Pendiente de espumar';
}

export interface Dia {
  f: string;
  /** [sku, producción, colchones, living, venta, no conforme] */
  m: number[][];
  /** Conteos físicos del día: sku → cantidad. */
  a: Record<string, number>;
}

/** Días con movimientos: el historial de la planilla + lo cargado en la web + los pedidos retirados. */
export function armarDias(d: MaiDatos, st: MaiEstado): Dia[] {
  const o: Dia[] = d.days.map((x) => ({ f: iso(x.d), m: x.m.map((e) => e.slice()), a: { ...x.a } }));
  const dia = (f: string): Dia => {
    let x = o.find((y) => y.f === f);
    if (!x) {
      x = { f, m: [], a: {} };
      o.push(x);
    }
    return x;
  };
  for (const c of st.cargas) {
    const x = dia(c.f);
    if (c.t === 5) x.a[c.i] = c.q;
    else {
      const e = [c.i, 0, 0, 0, 0, 0];
      e[c.t + 1] = c.q;
      x.m.push(e);
    }
  }
  for (const p of st.ped2 ?? []) {
    if (p.hist || !p.ret || p.i === '') continue;
    dia(p.ret).m.push([p.i, 0, 0, 0, p.q, 0]);
  }
  return o.sort((a, b) => a.f.localeCompare(b.f));
}

export function calcularStock(d: MaiDatos, dias: Dia[]): number[] {
  const s = d.ini.slice();
  for (const x of dias) {
    for (const i in x.a) s[+i] = x.a[i]!;
    for (const [i, p, c, l, v, n] of x.m) s[i!] = s[i!]! + p! - c! - l! - v! - n!;
  }
  return s;
}

export const idealDe = (sk: Sku[], st: MaiEstado): number[] => st.ideal ?? sk.map((x) => x.ideal);

/** Consumo por SKU y día de carga (solo días con consumo): colchones + living + ventas. */
function serieConsumo(sk: Sku[], dias: Dia[], desde: string) {
  const ds = dias.filter((d) => d.f >= desde && d.m.some((e) => e[2]! + e[3]! + e[4]! > 0));
  return { n: ds.length, por: sk.map((_, i) => ds.map((d) => d.m.reduce((a, e) => a + (e[0] === i ? e[2]! + e[3]! + e[4]! : 0), 0))) };
}

/** Tres meses para atrás desde el último día cargado. */
export function haceTresMeses(dias: Dia[]): string {
  const u = dias[dias.length - 1]!.f;
  const dt = new Date(`${u}T12:00:00Z`);
  dt.setUTCMonth(dt.getUTCMonth() - 3);
  return dt.toISOString().slice(0, 10);
}

export type ModoIdeal = 'p90' | 'prom';

/** Stock ideal para cubrir 2 días: «p90» = lo que alcanza 9 de cada 10 veces; «prom» = promedio de 2 días. */
export function sugerirIdeal(sk: Sku[], dias: Dia[], modo: ModoIdeal): { q: number; pares: number[] }[] {
  const s = serieConsumo(sk, dias, haceTresMeses(dias));
  return s.por.map((v) => {
    const pares = v.slice(1).map((x, k) => x + v[k]!);
    let q: number;
    if (modo === 'prom') q = Math.ceil((v.reduce((a, b) => a + b, 0) / s.n) * 2 - 1e-9);
    else {
      const o = pares.slice().sort((a, b) => a - b);
      q = o[Math.ceil(o.length * 0.9) - 1] || 0;
    }
    return { q, pares };
  });
}

export interface ConsumoArea {
  /** Por SKU: [colchones, living, ventas]. */
  m: number[][];
}

/** `desdeC` de 7 caracteres («2026-12») = ese mes; si no, desde esa fecha. */
export function consumoPorArea(sk: Sku[], dias: Dia[], desdeC: string): ConsumoArea {
  const ds = dias.filter((d) => (desdeC.length === 7 ? d.f.startsWith(desdeC) : d.f >= desdeC));
  const m = sk.map(() => [0, 0, 0]);
  for (const d of ds) for (const e of d.m) {
    m[e[0]!]![0]! += e[2]!;
    m[e[0]!]![1]! += e[3]!;
    m[e[0]!]![2]! += e[4]!;
  }
  return { m };
}

export interface LimitesPlan {
  tot: number;
  col: number;
  cil: number;
  ven: number;
}

/** Límites de espumado de 2 días (70 / 52 / 15 / 3), proporcionales a la cantidad de días del rango. */
export const limitesPlan = (N: number): LimitesPlan => ({
  tot: Math.round((70 * N) / 2),
  col: Math.round((52 * N) / 2),
  cil: Math.round((15 * N) / 2),
  ven: Math.round((3 * N) / 2),
});

export interface FilaPlan {
  i: number;
  x: Sku;
  /** Corte de poliéster por día del rango. */
  cs: number[];
  c: number;
  /** Kanban que sugiere (ideal − stock + lo espumado sin retirar). */
  k: number;
  /** Prioridad (0 a 4) o 99. */
  p: number;
  g: 'cil' | 'col';
  a: number;
  /** Venta sugerida por los pedidos del plan. */
  pv: number;
  v: number;
  /** Lo elegido a mano. */
  man: number | undefined;
  /** Kanban a espumar. */
  va: number;
}

export interface ResultadoPlan {
  filas: FilaPlan[];
  M: LimitesPlan;
  U: LimitesPlan;
  fuera: string[];
  tc: number[];
  T: { k: number; va: number; a: number; v: number; t: number; kg: number };
}

/**
 * Orden de la planilla de bloques a espumar (pedido de Mai, 28/12): por largo (276, 296, 312, 316, 356) y, dentro del mismo largo,
 * por ancho (188 x 276 antes que 198 x 276); los cilindros (1,80 diám.) al final. Dentro de la misma medida, el orden de los colores
 * de la tabla de medidas, así un mismo color no queda cortado por los pedidos nuevos.
 */
export function compararMedida(a: { i: number; x: Sku }, b: { i: number; x: Sku }): number {
  const clave = (x: Sku) => {
    const cil = /CILINDRO|diam/i.test(`${x.c} ${x.m}`) ? 1 : 0;
    const [ancho = 0, largo = 0] = (x.m.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => +n.replace(',', '.'));
    return [cil, cil ? 0 : largo, cil ? 0 : ancho];
  };
  const ka = clave(a.x), kb = clave(b.x);
  for (let j = 0; j < ka.length; j++) if (ka[j] !== kb[j]) return ka[j]! - kb[j]!;
  return a.i - b.i;
}

export function calcularPlanMai(
  sk: Sku[],
  st: MaiEstado,
  stock: number[],
  ideal: number[],
  rango: string[],
  corteDe: (f: string) => MaiCorteDia | undefined,
  skIdx: (clave: string) => number | undefined,
  clavePlan: string
): ResultadoPlan {
  const N = rango.length;
  const M = limitesPlan(N);
  const ped = st.ped2 ?? [];
  const filas: FilaPlan[] = sk.map((x, i) => {
    const cs = rango.map((d) => {
      const c = corteDe(d);
      if (!c) return 0;
      let q = 0;
      for (const k in c.s) if (skIdx(k) === i) q += c.s[k]!;
      return q;
    });
    const c = cs.reduce((a, b) => a + b, 0);
    const pr = PRIO.findIndex((n) => x.c.includes(n));
    const res = ped.filter((p) => !p.hist && p.esp && !p.ret && +p.i === i && p.i !== '').reduce((z, p) => z + p.q, 0);
    const k = Math.max(0, Math.ceil(ideal[i]! - stock[i]! + res));
    const pv = Math.ceil(ped.filter((p) => enPlan(p, clavePlan, st.enviados) && +p.i === i).reduce((z, p) => z + p.q, 0));
    return {
      i,
      x,
      cs,
      c,
      k,
      p: pr < 0 ? 99 : pr,
      g: /CILINDRO/i.test(x.c) ? 'cil' : 'col',
      a: st.agrega[i] || 0,
      pv,
      v: st.venta[clavePlan + i] ?? pv,
      man: k ? st.kb[clavePlan + i] : undefined,
      va: 0,
    };
  });
  const U: LimitesPlan = { tot: 0, col: 0, cil: 0, ven: 0 };
  for (const r of filas) {
    U.tot += r.c + r.a + r.v;
    U[r.g] += r.c + r.a;
    U.ven += r.v;
  }
  /* prioridad fija primero; después, lo que está más lejos del ideal */
  filas.sort((a, b) => a.p - b.p || b.k / (ideal[b.i] || 1) - a.k / (ideal[a.i] || 1) || b.k - a.k || a.i - b.i);
  for (const r of filas) {
    r.va = Math.max(0, Math.min(r.k, M.tot - U.tot, M[r.g] - U[r.g]));
    U.tot += r.va;
    U[r.g] += r.va;
  }
  /* lo elegido a mano pisa el automático sin mover el resto */
  for (const r of filas.filter((x) => x.man != null)) {
    U.tot += r.man! - r.va;
    U[r.g] += r.man! - r.va;
    r.va = r.man!;
  }
  const tc = rango.map(() => 0);
  const T = { k: 0, va: 0, a: 0, v: 0, t: 0, kg: 0 };
  const fuera: string[] = [];
  for (const r of filas) {
    const t = r.c + r.va + r.a + r.v;
    r.cs.forEach((q, j) => (tc[j] = tc[j]! + q));
    T.k += r.k;
    T.va += r.va;
    T.a += r.a;
    T.v += r.v;
    T.t += t;
    T.kg += t * r.x.kg;
    if (r.va < r.k) fuera.push(`${r.x.c} ${r.x.m}: ${r.k - r.va}`);
  }
  /* para mostrar (pantalla y planilla): por medida, de menor a mayor, y los cilindros al final; el reparto de arriba no cambia */
  filas.sort(compararMedida);
  return { filas, M, U, fuera, tc, T };
}
