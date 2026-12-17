import type { APIRoute } from 'astro';
import { getCostoM3Periodo } from '@/lib/odoo/logistica-costos';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { leerRango } from '@/lib/rango-fechas';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

const idx = (v: string | null, def: number) => (v !== null && /^\d+$/.test(v) && Number(v) <= 11 ? Number(v) : def);

// GET /api/logistica-costo-m3?year=2026&desde=9&hasta=11 — índice de costo por m³ ideal / real (LOG-03): evolutivo del año y detalle por carga del período.
export const GET: APIRoute = async ({ url }) => {
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  const desde = idx(url.searchParams.get('desde'), Number(hoy.slice(5, 7)) - 1);
  const hasta = Math.max(desde, idx(url.searchParams.get('hasta'), desde));
  return handleApiRoute(() => getCostoM3Periodo(year, desde, hasta, leerRango(url.searchParams)));
};
