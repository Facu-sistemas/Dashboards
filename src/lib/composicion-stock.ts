import { diferenciaDias, type Llegada } from './demora-logistica';

/**
 * LOG 04 · Composición del stock. Lógica pura, sin Odoo.
 *
 * Foto del stock físico de producto terminado, valorizado a costo, a una fecha de corte, en cuatro grupos que no se superponen:
 *  - Kanban: todo el stock físico Kanban, tenga o no pedido (se abre en dentro del máximo aprobado y excedente sobre el máximo).
 *  - No Kanban con pedido: unidades físicas asignadas a demanda pendiente, hasta el menor entre stock y demanda de la variante.
 *  - Reventa con cobertura hasta 90 días: stock de reventa sin pedido que se consume en 90 días al ritmo de despacho de la variante.
 *  - No Kanban sin pedido: el resto del stock No Kanban, que ningún pedido pendiente cubre (incluye productos con ventas recientes).
 * El costo es costo de inventario, no precio de venta. Lo que no se puede valorizar o clasificar se informa aparte, nunca como $0.
 */

/** Tramos de espera del stock No Kanban con pedido: verde 0–4 días, amarillo 5–10, rojo más de 10. */
export const TRAMOS_ESPERA = [
  { id: 'verde', etiqueta: '0–4 días', desde: 0, hasta: 4 },
  { id: 'amarillo', etiqueta: '5–10 días', desde: 5, hasta: 10 },
  { id: 'rojo', etiqueta: 'Más de 10 días', desde: 11, hasta: Infinity },
] as const;
export type TramoEspera = (typeof TRAMOS_ESPERA)[number]['id'];

export const tramoDeEspera = (dias: number): TramoEspera => (dias <= 4 ? 'verde' : dias <= 10 ? 'amarillo' : 'rojo');

/** Ventana sin despacho a cliente que marca el subconjunto "sin despacho" del stock sin pedido. */
export const DIAS_SIN_DESPACHO = 90;

/** Cobertura de la reventa sin pedido: saludable hasta 60 días, alerta de 61 a 90, excedente más de 90. */
export const COBERTURA_SALUDABLE_DIAS = 60;
export const COBERTURA_MAXIMA_DIAS = 90;
/** Con menos días de disponibilidad que estos el ritmo no es confiable (los primeros despachos liberan preventas): queda a revisar. Parámetro a validar. */
export const MIN_DIAS_OBSERVADOS = 30;

export interface InicioUnidades {
  cantidad: number;
  inicio: string;
  dias: number;
}

/**
 * Espera de las unidades No Kanban con pedido: la unidad disponible más vieja se empareja con la demanda pendiente más vieja (FIFO) y el reloj
 * arranca en la mayor de las dos fechas (la misma fecha de inicio de LOG 05); la espera llega hasta el corte en vez de hasta el despacho.
 */
export function iniciosPendientes(unidades: Llegada[], demandas: Llegada[], corte: string): InicioUnidades[] {
  const u = [...unidades].filter((x) => x.cantidad > 0).sort((a, b) => a.fecha.localeCompare(b.fecha)).map((x) => ({ ...x }));
  const d = [...demandas].filter((x) => x.cantidad > 0).sort((a, b) => a.fecha.localeCompare(b.fecha)).map((x) => ({ ...x }));
  const out: InicioUnidades[] = [];
  let i = 0;
  let j = 0;
  while (i < u.length && j < d.length) {
    const q = Math.min(u[i]!.cantidad, d[j]!.cantidad);
    const inicio = u[i]!.fecha > d[j]!.fecha ? u[i]!.fecha : d[j]!.fecha;
    out.push({ cantidad: q, inicio, dias: Math.max(0, diferenciaDias(inicio, corte)) });
    u[i]!.cantidad -= q;
    d[j]!.cantidad -= q;
    if (u[i]!.cantidad <= 1e-9) i++;
    if (d[j]!.cantidad <= 1e-9) j++;
  }
  return out;
}

export interface ProductoCorte {
  id: number;
  nombre: string;
  categoria: string;
  familia: 'colchones' | 'sillones' | 'reventa';
  kanban: boolean;
  /** Unidades físicas al corte (suma de las capas de valoración). */
  stock: number;
  /** Valor a costo al corte. Null = sin costo confiable: no se convierte en $0. */
  valor: number | null;
  /** Demanda confirmada pendiente de entrega al corte. */
  pendiente: number;
  /** Máximo aprobado (solo Kanban). Null = sin máximo aprobado: excepción visible. */
  maximo: number | null;
  /** Unidades despachadas a cliente en los 90 días terminados al corte. */
  despachado90: number;
  /** Días de la ventana de 90 en que la variante ya había ingresado al depósito (90 = toda la ventana). Null = sin ingreso registrado. */
  diasObservados?: number | null;
  /** Espera de las unidades No Kanban con pedido; null = no se pudo reconstruir (todas van a la bolsa de excepciones). */
  inicios: InicioUnidades[] | null;
}

export interface UV {
  u: number;
  v: number;
}
const cero = (): UV => ({ u: 0, v: 0 });
const sumaUV = (a: UV, b: UV): UV => ({ u: a.u + b.u, v: a.v + b.v });

export type CalidadCobertura = 'suficiente' | 'parcial' | 'preliminar' | 'sin-salidas' | 'sin-historia';
export interface CoberturaProducto {
  /** Unidades despachadas por día observado; null si no hay historia. */
  porDia: number | null;
  /** Stock ÷ ritmo. Infinity = sin salidas; null = no estimable. */
  diasFisica: number | null;
  /** Stock sin pedido ÷ ritmo. */
  diasSinPedido: number | null;
  calidad: CalidadCobertura;
}

const unidadesConPedido = (p: Pick<ProductoCorte, 'stock' | 'pendiente' | 'kanban'>) => (p.kanban ? 0 : Math.min(p.stock, Math.max(0, p.pendiente)));

export function coberturaDe(p: Pick<ProductoCorte, 'stock' | 'pendiente' | 'kanban' | 'despachado90' | 'diasObservados'>): CoberturaProducto {
  const dias = p.diasObservados ?? null;
  if (dias === null || dias <= 0) return { porDia: null, diasFisica: null, diasSinPedido: null, calidad: 'sin-historia' };
  const porDia = Math.max(0, p.despachado90) / dias;
  const cubre = (u: number) => (u <= 0 ? 0 : porDia > 0 ? u / porDia : Infinity);
  const calidad: CalidadCobertura = dias < MIN_DIAS_OBSERVADOS ? 'preliminar' : porDia <= 0 ? 'sin-salidas' : dias < COBERTURA_MAXIMA_DIAS ? 'parcial' : 'suficiente';
  return { porDia, diasFisica: cubre(p.stock), diasSinPedido: cubre(p.stock - unidadesConPedido(p)), calidad };
}

/** Reparte las unidades de reventa sin pedido en saludable / alerta / excedente, en unidades enteras hacia abajo para no pasar el límite. */
export function repartirCobertura(sinPedido: number, porDia: number): { saludable: number; alerta: number; excedente: number } {
  // El épsilon evita que 60 × (90 / 90) o similares caigan una unidad por redondeo binario.
  const q60 = Math.min(sinPedido, Math.floor(COBERTURA_SALUDABLE_DIAS * porDia + 1e-9));
  const q90 = Math.min(sinPedido, Math.floor(COBERTURA_MAXIMA_DIAS * porDia + 1e-9));
  return { saludable: q60, alerta: q90 - q60, excedente: sinPedido - q90 };
}

export interface ClasificacionProducto {
  kanban: UV;
  kDentro: UV;
  kExceso: UV;
  /** Kanban sin máximo aprobado: no se reparte entre dentro y excedente. */
  kSinMaximo: UV;
  conPedido: UV;
  /** Con pedido por tramo de espera. */
  espera: Record<TramoEspera, UV>;
  /** Con pedido cuya espera no se pudo calcular (bolsa de excepciones). */
  esperaSinInicio: UV;
  /** Reventa sin pedido con cobertura de hasta 60 días y de 61 a 90. Las dos forman la tarjeta "Reventa con cobertura hasta 90 días". */
  reventaSaludable: UV;
  reventaAlerta: UV;
  /** No Kanban sin pedido, ya sin la reventa con cobertura admisible. */
  sinPedido: UV;
  /** Subconjunto de sin pedido: reventa con historia que supera los 90 días de cobertura. */
  reventaExcedente: UV;
  /** Subconjunto de sin pedido: reventa sin historia suficiente para estimar la cobertura; hay que revisarla a mano. */
  reventaRevisar: UV;
  /** Subconjunto de sin pedido: productos sin despacho a cliente en los últimos 90 días. No se suma al total. */
  sinPedidoSinDespacho: UV;
  /** Unidades de productos sin costo confiable (no entran en ningún valor). */
  sinValorar: number;
}

export const clasificacionVacia = (): ClasificacionProducto => ({
  kanban: cero(),
  kDentro: cero(),
  kExceso: cero(),
  kSinMaximo: cero(),
  conPedido: cero(),
  espera: { verde: cero(), amarillo: cero(), rojo: cero() },
  esperaSinInicio: cero(),
  reventaSaludable: cero(),
  reventaAlerta: cero(),
  sinPedido: cero(),
  reventaExcedente: cero(),
  reventaRevisar: cero(),
  sinPedidoSinDespacho: cero(),
  sinValorar: 0,
});

export function clasificarProducto(p: ProductoCorte): ClasificacionProducto {
  const c = clasificacionVacia();
  if (!(p.stock > 0)) return c;
  if (p.valor === null) {
    c.sinValorar = p.stock;
    return c;
  }
  const costo = p.valor / p.stock;
  const uv = (u: number): UV => ({ u, v: u * costo });

  if (p.kanban) {
    c.kanban = uv(p.stock);
    if (p.maximo === null) c.kSinMaximo = uv(p.stock);
    else {
      c.kDentro = uv(Math.min(p.stock, p.maximo));
      c.kExceso = uv(Math.max(0, p.stock - p.maximo));
    }
    return c;
  }

  const con = Math.min(p.stock, Math.max(0, p.pendiente));
  c.conPedido = uv(con);
  const libre = p.stock - con;
  c.sinPedido = uv(libre);
  if (p.familia === 'reventa' && libre > 0) {
    const cob = coberturaDe(p);
    if (cob.porDia === null || cob.calidad === 'preliminar') c.reventaRevisar = uv(libre);
    else {
      const r = repartirCobertura(libre, cob.porDia);
      c.reventaSaludable = uv(r.saludable);
      c.reventaAlerta = uv(r.alerta);
      c.reventaExcedente = uv(r.excedente);
      c.sinPedido = c.reventaExcedente;
    }
  }
  if (p.despachado90 <= 0) c.sinPedidoSinDespacho = c.sinPedido;
  let asignadas = 0;
  for (const i of p.inicios ?? []) {
    const q = Math.min(i.cantidad, con - asignadas);
    if (q <= 0) break;
    c.espera[tramoDeEspera(i.dias)] = sumaUV(c.espera[tramoDeEspera(i.dias)], uv(q));
    asignadas += q;
  }
  if (con - asignadas > 1e-9) c.esperaSinInicio = uv(con - asignadas);
  return c;
}

export function sumarClasificaciones(lista: ClasificacionProducto[]): ClasificacionProducto {
  const t = clasificacionVacia();
  for (const c of lista) {
    t.kanban = sumaUV(t.kanban, c.kanban);
    t.kDentro = sumaUV(t.kDentro, c.kDentro);
    t.kExceso = sumaUV(t.kExceso, c.kExceso);
    t.kSinMaximo = sumaUV(t.kSinMaximo, c.kSinMaximo);
    t.conPedido = sumaUV(t.conPedido, c.conPedido);
    for (const k of ['verde', 'amarillo', 'rojo'] as const) t.espera[k] = sumaUV(t.espera[k], c.espera[k]);
    t.esperaSinInicio = sumaUV(t.esperaSinInicio, c.esperaSinInicio);
    for (const k of ['reventaSaludable', 'reventaAlerta', 'sinPedido', 'reventaExcedente', 'reventaRevisar'] as const) t[k] = sumaUV(t[k], c[k]);
    t.sinPedidoSinDespacho = sumaUV(t.sinPedidoSinDespacho, c.sinPedidoSinDespacho);
    t.sinValorar += c.sinValorar;
  }
  return t;
}

/** Reventa sin pedido con cobertura de hasta 90 días (saludable + alerta). */
export const reventaHasta90 = (c: ClasificacionProducto): UV => sumaUV(c.reventaSaludable, c.reventaAlerta);

/** Total valorizado calculable = Kanban + No Kanban con pedido + Reventa hasta 90 días + No Kanban sin pedido. */
export const totalValorizado = (c: ClasificacionProducto): UV => sumaUV(sumaUV(sumaUV(c.kanban, c.conPedido), reventaHasta90(c)), c.sinPedido);

/** Participación de un valor sobre el total valorizado del mismo corte y filtro (null si no hay stock). */
export const participacion = (parte: number, total: number): number | null => (total > 0 ? (parte / total) * 100 : null);
