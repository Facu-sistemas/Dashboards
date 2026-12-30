import type { APIRoute } from 'astro';
import { getLimitesPlazo, getProduccionPlazoMes } from '@/lib/odoo/produccion-plazo';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';
import { conGuardado } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/logistica-produccion-plazo?year=2026&desde=0&hasta=11 — órdenes de producción contra pedido del período y límite de días de cada mes.
export const GET: APIRoute = async ({ url }) => {
  const y = url.searchParams.get('year') ?? '';
  const year = /^\d{4}$/.test(y) ? Number(y) : Number(getArgentinaTodayIso().slice(0, 4));
  const idx = (k: string, def: number) => { const n = Number(url.searchParams.get(k) ?? def); return Number.isInteger(n) && n >= 0 && n <= 11 ? n : def; };
  const desde = idx('desde', 0);
  const hasta = Math.max(desde, idx('hasta', 11));
  return handleApiRoute(() => conGuardado(url, `produccion-plazo2:${year}:${desde}:${hasta}`, async () => {
    const meses = Array.from({ length: hasta - desde + 1 }, (_, i) => `${year}-${String(desde + i + 1).padStart(2, '0')}`);
    const [ordenes, limites] = await Promise.all([Promise.all(meses.map(getProduccionPlazoMes)), getLimitesPlazo(meses)]);
    return { ordenes: ordenes.flat(), limites };
  }));
};
