import type { APIRoute } from 'astro';
import { leerScrap } from '@/lib/scrap-datos';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { handleApiRoute } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/scrap[?refresh=1] — desperdicio de las hojas de Google de Producción + consumo de Odoo (solo lectura).
// Devuelve todo el histórico: el filtro por fechas lo hace la pantalla. refresh=1 (botón "Forzar sincronización") descarta la caché
// de las hojas y de Odoo; se limita a una vez cada 10 s (forzar-sync.ts).
export const GET: APIRoute = async ({ url }) =>
  handleApiRoute(() => {
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion(['scrap-datos', 'scrap-sheets', 'read_group::']);
    return leerScrap();
  });
