import type { APIRoute } from 'astro';
import { getCostosLogisticosPeriodo } from '@/lib/odoo/logistica-costos';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { leerRango } from '@/lib/rango-fechas';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

const idx = (v: string | null, def: number) => (v !== null && /^\d+$/.test(v) && Number(v) <= 11 ? Number(v) : def);

// GET /api/logistica-costos?year=2026&desde=9&hasta=11 — gastos de logística vs facturación (LOG-02): evolutivo del año y detalle del período.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  const desde = idx(url.searchParams.get('desde'), Number(hoy.slice(5, 7)) - 1);
  const hasta = Math.max(desde, idx(url.searchParams.get('hasta'), desde));
  return handleApiRoute(() => getCostosLogisticosPeriodo(year, desde, hasta, leerRango(url.searchParams)));
};
