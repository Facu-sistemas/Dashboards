import type { APIRoute } from 'astro';
import { getEficienciaCarga12Meses } from '@/lib/odoo/logistica-carga-real';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-carga-eficiencia — eficiencia de carga mensual de los últimos 12 meses (LOG 07).
export const GET: APIRoute = () => handleApiRoute(() => getEficienciaCarga12Meses());
