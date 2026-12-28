import { diferenciaDias, type Llegada } from './demora-logistica';

/**
 * LOG 04 · Composición del stock. Lógica pura, sin Odoo.
 *
 * Foto del stock físico de producto terminado, valorizado a costo, a una fecha de corte, en tres grupos que no se superponen:
 *  - Kanban: todo el stock físico Kanban, tenga o no pedido (se abre en dentro del máximo aprobado y excedente sobre el máximo).
 *  - No Kanban con pedido: unidades físicas asignadas a demanda pendiente, hasta el menor entre stock y demanda de la variante.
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
  /** Espera de las unidades No Kanban con pedido; null = no se pudo reconstruir (todas van a la bolsa de excepciones). */
  inicios: InicioUnidades[] | null;
}

export interface UV {
  u: number;
  v: number;
}
const cero = (): UV => ({ u: 0, v: 0 });
const sumaUV = (a: UV, b: UV): UV => ({ u: a.u + b.u, v: a.v + b.v });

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
  sinPedido: UV;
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
  sinPedido: cero(),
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
  c.sinPedido = uv(p.stock - con);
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
    t.sinPedido = sumaUV(t.sinPedido, c.sinPedido);
    t.sinPedidoSinDespacho = sumaUV(t.sinPedidoSinDespacho, c.sinPedidoSinDespacho);
    t.sinValorar += c.sinValorar;
  }
  return t;
}

/** Total valorizado calculable = Kanban + No Kanban con pedido + No Kanban sin pedido. */
export const totalValorizado = (c: ClasificacionProducto): UV => sumaUV(sumaUV(c.kanban, c.conPedido), c.sinPedido);

/** Participación de un valor sobre el total valorizado del mismo corte y filtro (null si no hay stock). */
export const participacion = (parte: number, total: number): number | null => (total > 0 ? (parte / total) * 100 : null);
