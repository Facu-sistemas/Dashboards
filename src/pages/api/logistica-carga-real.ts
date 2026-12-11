import type { APIRoute } from 'astro';
import { getCargaRealMes, getCargaRealPeriodo } from '@/lib/odoo/logistica-carga-real';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

const idx = (v: string | null, def: number) => (v !== null && /^\d+$/.test(v) && Number(v) <= 11 ? Number(v) : def);

// GET /api/logistica-carga-real?year=2026&desde=9&hasta=11 — eficiencia de carga del período (índices de mes 0-11; sin parámetros: el mes en curso).
// GET /api/logistica-carga-real?mes=YYYY-MM — un solo mes.
export const GET: APIRoute = async ({ url }) => {
  const mes = url.searchParams.get('mes');
  if (mes && /^\d{4}-\d{2}$/.test(mes)) return handleApiRoute(() => getCargaRealMes(mes));
  const hoy = getArgentinaTodayIso();
  const year = /^\d{4}$/.test(url.searchParams.get('year') ?? '') ? Number(url.searchParams.get('year')) : Number(hoy.slice(0, 4));
  const mesActual = Number(hoy.slice(5, 7)) - 1;
  const desde = idx(url.searchParams.get('desde'), mesActual);
  const hasta = Math.max(desde, idx(url.searchParams.get('hasta'), desde));
  return handleApiRoute(() => getCargaRealPeriodo(year, desde, hasta));
};
