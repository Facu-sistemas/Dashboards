import type { APIRoute } from 'astro';
import { getRotacionMes, type RotacionMes } from '@/lib/odoo/logistica-rotacion';
import { enriquecerConPolitica } from '@/lib/odoo/logistica-rotacion-politica';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { filasSinPedido } from '@/lib/stock-sin-pedido';
import { handleApiRoute } from '@/lib/api-helpers';
import { conGuardado } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/stock-sin-pedido?year=2026 — stock No Kanban sin pedido, producto por producto, al cierre de cada mes del año.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  return handleApiRoute(() => conGuardado(url, `stock-sin-pedido:${year}`, async () => {
    const meses = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((m) => m <= hoy.slice(0, 7));
    const cortes: RotacionMes[] = [];
    // De a 3 por vez, igual que Rotación de stock, para no castigar a Odoo.
    for (let i = 0; i < meses.length; i += 3) cortes.push(...(await Promise.all(meses.slice(i, i + 3).map(getRotacionMes))));
    // Una sola consulta de política para todos los productos del año. Los pedidos pendientes son los de hoy.
    const unicos = [...new Map(cortes.flatMap((c) => c.productos).map((p) => [p.id, p])).values()];
    const politica = new Map((await enriquecerConPolitica(unicos)).map((p) => [p.id, p]));
    return { year, meses: cortes.map((c) => ({ mes: c.mes, corte: c.corte, productos: filasSinPedido(c.productos, politica) })) };
  }));
};
