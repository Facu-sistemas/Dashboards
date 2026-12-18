import type { APIRoute } from 'astro';
import { getRotacionAnio } from '@/lib/odoo/logistica-rotacion';
import { enriquecerConPolitica } from '@/lib/odoo/logistica-rotacion-politica';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-rotacion?year=2026&mes=10 (índice de mes 0-11) — evolutivo del año y ranking de productos por rotación al cierre de ese mes.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  const m = url.searchParams.get('mes');
  const mesIdx = m !== null && /^\d+$/.test(m) && Number(m) <= 11 ? Number(m) : Number(hoy.slice(5, 7)) - 1;
  return handleApiRoute(async () => {
    const r = await getRotacionAnio(year, mesIdx);
    // Kanban / No Kanban, familia y pedidos pendientes solo para el detalle del mes elegido (el evolutivo no lo necesita).
    return { ...r, detalle: { ...r.detalle, productos: await enriquecerConPolitica(r.detalle.productos) } };
  });
};
