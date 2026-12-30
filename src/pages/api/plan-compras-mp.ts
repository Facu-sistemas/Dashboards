import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { forzarSincronizacion } from '@/lib/odoo/forzar-sync';
import { CACHE_PREFIX_PLAN_COMPRAS, getPlanComprasMp, type PlanEditado } from '@/lib/odoo/plan-compras-mp';
import { editarPlanCompras } from '@/lib/compras-editores';

export const prerender = false;

// GET /api/plan-compras-mp[?refresh=1] — plan de ventas/producción (hoja del año de Equipo de gestión) llevado a consumo, política y
// estado del stock de cada insumo (materia prima y reventa), con el stock, costo y OC en camino de Odoo de hoy. Solo lectura.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('compras')) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  return handleApiRoute(async () => {
    if (url.searchParams.get('refresh') === '1') forzarSincronizacion([CACHE_PREFIX_PLAN_COMPRAS, 'base-insumos', 'aviso-quiebre-ocs:', 'search_read::', 'rotacion-gasto-detalle:oc-pendientes:']);
    // puedeEditar: la política y las excepciones las edita solo Marly, Jacqueline o dev; los demás las ven en solo lectura.
    return { ...(await getPlanComprasMp()), puedeEditar: editarPlanCompras(locals.usuario) };
  });
};

// POST /api/plan-compras-mp { plan: { produccionColchones, produccionSillones, ventasColchones } } — mismo cálculo con un plan de
// producción editado a mano (escenario del tab Presupuesto de compras). No escribe nada: ni en Odoo ni en Supabase.
export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('compras')) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  return handleApiRoute(async () => {
    const body = (await request.json().catch(() => null)) as { plan?: Record<string, unknown> } | null;
    const lista = (v: unknown) => (Array.isArray(v) ? v.slice(0, 24).map((x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0)) : []);
    const plan = body?.plan;
    if (!plan) throw new Error('Falta el plan editado');
    const editado: PlanEditado = { produccionColchones: lista(plan.produccionColchones), produccionSillones: lista(plan.produccionSillones), ventasColchones: lista(plan.ventasColchones) };
    return { ...(await getPlanComprasMp(editado)), puedeEditar: editarPlanCompras(locals.usuario) };
  });
};
