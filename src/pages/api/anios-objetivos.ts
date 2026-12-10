import type { APIRoute } from 'astro';
import { getAniosConObjetivos } from '@/lib/odoo/gerencia-objetivos';
import { withTtlCache } from '@/lib/cache';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/anios-objetivos → años con objetivos cargados en la planilla de gestión de Odoo (alimenta el selector de año).
export const GET: APIRoute = async () => handleApiRoute(() => withTtlCache('anios-objetivos:v1', 10 * 60 * 1000, getAniosConObjetivos));
