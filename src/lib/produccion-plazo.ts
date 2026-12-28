/**
 * Cumplimiento de plazo de producción: días corridos desde la fecha del pedido hasta el fin de la orden de producción.
 * Lógica pura, sin Odoo. Solo sillones y colchones; fuera de plazo = MÁS días que el máximo.
 */
export type FamiliaPlazo = 'sillones' | 'colchones';
export const FAMILIAS_PLAZO: [FamiliaPlazo, string][] = [['sillones', 'Sillones'], ['colchones', 'Colchones']];
export const MAXIMO_DIAS: Record<FamiliaPlazo, number> = { sillones: 45, colchones: 20 };

/** Orden de producción terminada y fabricada para un pedido de venta. */
export interface OrdenPlazo {
  mo: string;
  pedido: string;
  producto: string;
  familia: FamiliaPlazo;
  fechaPedido: string;
  cierre: string;
  dias: number;
  cant: number;
}

/** Pedidos de venta citados en el origen de la orden de producción (S12345). */
export const pedidosDeOrigen = (origin: string | false | null | undefined): string[] => (origin || '').match(/\bS\d+\b/g) ?? [];

export const diasEntre = (desde: string, hasta: string) => Math.max(0, Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000));

export interface Resumen {
  total: number;
  fuera: number;
}

export function resumir(ordenes: Pick<OrdenPlazo, 'familia' | 'dias' | 'cant'>[]): Record<FamiliaPlazo, Resumen> {
  const r: Record<FamiliaPlazo, Resumen> = { sillones: { total: 0, fuera: 0 }, colchones: { total: 0, fuera: 0 } };
  for (const o of ordenes) {
    r[o.familia].total += o.cant;
    if (o.dias > MAXIMO_DIAS[o.familia]) r[o.familia].fuera += o.cant;
  }
  return r;
}

export const fueraDePlazo = (ordenes: OrdenPlazo[]): OrdenPlazo[] =>
  ordenes.filter((o) => o.dias > MAXIMO_DIAS[o.familia]).sort((a, b) => b.dias - a.dias || b.cant - a.cant);
