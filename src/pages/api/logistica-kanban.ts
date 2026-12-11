import type { APIRoute } from 'astro';
import { getKanbanData } from '@/lib/odoo/kanban';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/logistica-kanban — Kanban de colchones: pronóstico por producto vs. niveles de seguridad, pedido y máximo, más las OP pendientes.
export const GET: APIRoute = async () => handleApiRoute(() => getKanbanData());
