/**
 * Comercial > Stock sin pedido: stock No Kanban que ningún pedido pendiente cubre, a costo, al cierre de cada mes.
 * Mismo criterio que la tarjeta "No Kanban sin pedido" de Logística > Rotación de stock. No mira la rotación.
 */

export interface ProductoCorte {
  id: number;
  nombre: string;
  categoria: string;
  stock: number;
  valor: number;
}

export interface PoliticaHoy {
  kanban: boolean;
  /** Pedidos confirmados sin entregar, hoy. */
  pendiente: number;
}

export interface FilaSinPedido {
  id: number;
  nombre: string;
  categoria: string;
  unidades: number;
  valor: number;
}

export function filasSinPedido(productos: ProductoCorte[], politica: Map<number, PoliticaHoy>): FilaSinPedido[] {
  return productos
    .flatMap((p) => {
      const pol = politica.get(p.id);
      // Sin valor a costo no suma plata: suelen ser fichas viejas o archivadas que inflan las unidades.
      if (pol?.kanban || p.stock <= 0 || p.valor <= 0) return [];
      const unidades = Math.round((p.stock - Math.min(p.stock, pol?.pendiente ?? 0)) * 10) / 10;
      if (unidades <= 0) return [];
      return [{ id: p.id, nombre: p.nombre, categoria: p.categoria, unidades, valor: (p.valor * unidades) / p.stock }];
    })
    .sort((a, b) => b.valor - a.valor);
}
