import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { leerGestion } from '@/lib/supabase/aviso-quiebre';
import { getAvisoQuiebreVivo, getEstadoAvisoDinamico } from '@/lib/odoo/aviso-quiebre-vivo';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import snapshot from '@/data/aviso-quiebre.json';

export const prerender = false;

type UsuarioMin = { username: string; rol: string; areasPermitidas: string[] } | undefined;
const verCompras = (u: UsuarioMin) => !!u && u.areasPermitidas.includes('compras');
// Mismo criterio que Presupuesto MP: sube la versión semanal solo el perfil de Compras (marly) y el rol dev.
const editarCompras = (u: UsuarioMin) => verCompras(u) && (u!.rol === 'dev' || u!.username.trim().toLowerCase() === 'marly');


// GET /api/aviso-quiebre — lista y niveles calculados con Odoo hoy + capa en vivo (OC, stock) + estado de gestión compartido.
export const GET: APIRoute = async ({ locals, url }) => {
  if (!verCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'Sin permiso' }, { status: 403 });
  return handleApiRoute(async () => {
    if (url.searchParams.get('forzar') === '1') forzarSincronizacion(['base-insumos', 'aviso-quiebre-ocs:', 'aviso-quiebre-consumos:', 'aviso-quiebre-lead:', 'search_read::']);
    // La lista, el origen, la clase ABC, el lead time y el nivel salen de Odoo hoy. Si Odoo falla, se muestra la última foto guardada en el código.
    let estado = snapshot as unknown as Awaited<ReturnType<typeof getEstadoAvisoDinamico>>;
    let dinamico = false;
    try {
      estado = await getEstadoAvisoDinamico();
      dinamico = true;
    } catch (e) {
      console.error('[aviso-quiebre-dinamico]', e);
    }
    const [vivo, vistos] = await Promise.all([
      getAvisoQuiebreVivo(estado.alertas.map((a) => ({ sku: a.sku, cat: a.cat }))).catch((e) => {
        console.error('[aviso-quiebre-vivo]', e);
        return null;
      }),
      leerGestion(estado.version),
    ]);
    return {
      estado,
      origen: dinamico ? 'odoo' : 'foto',
      vivo,
      gestion: vistos.items,
      gestionDisponible: vistos.disponible,
      yo: locals.usuario!.username,
      puedeEditar: editarCompras(locals.usuario),
    };
  });
};
