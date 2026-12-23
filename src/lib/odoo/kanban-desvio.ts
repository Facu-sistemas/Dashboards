import type { KanbanProducto } from './kanban';

/**
 * Desvío económico absoluto del Kanban (indicador compartido de Logística y Planificación). Función pura, sin consultas.
 *
 *   sobrestock (u)  = MAX(0, stock − máximo)          faltante (u) = MAX(0, punto de pedido − stock)
 *   sobrestock ($)  = sobrestock (u) × costo unitario  faltante ($) = faltante (u) × costo unitario
 *   desvío total    = Σ sobrestock ($) + Σ faltante ($)   — los dos importes son positivos y NO se compensan entre referencias.
 *
 * Entre el punto de pedido y el máximo el desvío es cero (no incentiva llenar siempre hasta el máximo). Dos fotos:
 *  - Física: con el stock a mano. Es capital y espacio realmente ocupados / faltante frente al rango.
 *  - Proyectada: con la posición (stock + producción planificada − pendiente de entrega). Es lo anticipado, no dinero ya invertido.
 * Los niveles son los vigentes del tablero (ya escalados por el factor de capacidad). El faltante a costo NO es venta perdida.
 * Sin costo unitario el producto no se valoriza: sus unidades se cuentan aparte (`sinCosto`).
 */

export interface DesvioProducto {
  id: number;
  nombre: string;
  costoUnitario: number | null;
  costoOrigen: KanbanProducto['costoOrigen'];
  stock: number;
  posicion: number;
  puntoPedido: number;
  nivelMaximo: number;
  /** Unidades de OP con fecha vencida: sostienen la posición proyectada con una fecha no confiable. */
  planificadaAtrasada: number;
  fisica: Foto;
  proyectada: Foto;
}

export interface Foto {
  sobreU: number;
  faltaU: number;
  sobre: number;
  falta: number;
  total: number;
}

export interface DesvioKanban {
  fisica: { sobre: number; falta: number; total: number; sobreU: number; faltaU: number };
  proyectada: { sobre: number; falta: number; total: number; sobreU: number; faltaU: number };
  /** Productos con desvío pero sin costo unitario: no entran en los pesos. */
  sinCosto: { productos: number; unidades: number };
  /** Costo tomado del costo estándar y no de las capas de valoración. */
  aproximados: number;
  productos: DesvioProducto[];
}

export function fotoDe(nivel: number, puntoPedido: number, maximo: number, costo: number | null): Foto {
  const sobreU = Math.max(0, nivel - maximo);
  const faltaU = Math.max(0, puntoPedido - nivel);
  const sobre = costo === null ? 0 : sobreU * costo;
  const falta = costo === null ? 0 : faltaU * costo;
  return { sobreU, faltaU, sobre, falta, total: sobre + falta };
}

export function desvioKanban(productos: Pick<KanbanProducto, 'id' | 'nombre' | 'costoUnitario' | 'costoOrigen' | 'stock' | 'pronostico' | 'puntoPedido' | 'nivelMaximo' | 'planificadaAtrasada'>[]): DesvioKanban {
  const filas: DesvioProducto[] = productos.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    costoUnitario: p.costoUnitario,
    costoOrigen: p.costoOrigen,
    stock: p.stock,
    posicion: p.pronostico,
    puntoPedido: p.puntoPedido,
    nivelMaximo: p.nivelMaximo,
    planificadaAtrasada: p.planificadaAtrasada,
    fisica: fotoDe(p.stock, p.puntoPedido, p.nivelMaximo, p.costoUnitario),
    proyectada: fotoDe(p.pronostico, p.puntoPedido, p.nivelMaximo, p.costoUnitario),
  }));
  const suma = (k: 'fisica' | 'proyectada') => ({
    sobre: filas.reduce((a, f) => a + f[k].sobre, 0),
    falta: filas.reduce((a, f) => a + f[k].falta, 0),
    total: filas.reduce((a, f) => a + f[k].total, 0),
    sobreU: filas.reduce((a, f) => a + f[k].sobreU, 0),
    faltaU: filas.reduce((a, f) => a + f[k].faltaU, 0),
  });
  const sin = filas.filter((f) => f.costoUnitario === null && (f.fisica.sobreU > 0 || f.fisica.faltaU > 0 || f.proyectada.sobreU > 0 || f.proyectada.faltaU > 0));
  return {
    fisica: suma('fisica'),
    proyectada: suma('proyectada'),
    sinCosto: { productos: sin.length, unidades: sin.reduce((a, f) => a + f.fisica.sobreU + f.fisica.faltaU, 0) },
    aproximados: filas.filter((f) => f.costoOrigen === 'costo estándar (aproximado)').length,
    productos: filas.sort((a, b) => b.fisica.total - a.fisica.total || b.proyectada.total - a.proyectada.total),
  };
}
