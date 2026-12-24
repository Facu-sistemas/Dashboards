import type { APIRoute } from 'astro';
import { getPropuestaKanban } from '@/lib/odoo/logistica-kanban-propuesta';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-kanban-propuesta — propuesta dinámica de SKU Kanban (altas y bajas), cobertura, exclusivos y cantidad sugerida a fabricar. Solo propone.
export const GET: APIRoute = async () => handleApiRoute(() => getPropuestaKanban());
