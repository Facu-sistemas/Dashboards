/**
 * Participación física del Kanban (spec Martín 24/12): unidades físicas de productos Kanban ÷ unidades físicas totales de la categoría
 * macro Colchones (espuma, EPS, resortes y bases) al corte. Solo unidades: nunca dinero ni volumen equivalente. Es un resultado compartido
 * con Planificación y Producción, no una evaluación de Logística sola.
 */
export const OBJETIVO_PARTICIPACION_KANBAN = 70;

export interface ProductoStockFisico {
  familia: 'colchones' | 'sillones' | 'reventa';
  kanban: boolean;
  stock: number;
}

export interface ParticipacionKanban {
  kanban: number;
  noKanban: number;
  total: number;
  /** Null cuando no hay stock del universo (se muestra "sin datos"). */
  pct: number | null;
  pctNoKanban: number | null;
}

export function participacionKanban(productos: ProductoStockFisico[]): ParticipacionKanban {
  let kanban = 0;
  let noKanban = 0;
  for (const p of productos) {
    if (p.familia !== 'colchones' || !(p.stock > 0)) continue;
    if (p.kanban) kanban += p.stock;
    else noKanban += p.stock;
  }
  const total = kanban + noKanban;
  return { kanban, noKanban, total, pct: total > 0 ? (kanban / total) * 100 : null, pctNoKanban: total > 0 ? (noKanban / total) * 100 : null };
}
