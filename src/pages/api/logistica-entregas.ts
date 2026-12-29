import type { APIRoute } from 'astro';
import { getLogisticaMovimientos } from '@/lib/odoo/logistica-movimientos';
import { handleApiRoute } from '@/lib/api-helpers';
import { guardarUltimo } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/logistica-entregas — recalcula Logística > Entregas y lo guarda. La pantalla se abre con lo guardado, pide esto
// por detrás y se recarga; por eso no devuelve los datos.
export const GET: APIRoute = async () =>
  handleApiRoute(async () => {
    await guardarUltimo('entregas', await getLogisticaMovimientos());
    return { listo: true };
  });
