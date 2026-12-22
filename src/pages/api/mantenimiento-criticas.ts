import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getEquiposMantenimiento } from '@/lib/odoo/mantenimiento';
import { desmarcarCritica, getCriticas, marcarCritica } from '@/lib/supabase/mantenimiento-criticas';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { tabVisible } from '@/lib/tab-acceso';
import { AREAS } from '@/lib/areas.config';

export const prerender = false;

const AREA = 'planta';

function permitido(usuario: App.Locals['usuario']): boolean {
  if (!usuario?.areasPermitidas.includes(AREA)) return false;
  const tab = AREAS.find((a) => a.slug === AREA)?.tabs.find((t) => t.slug === 'mantenimiento');
  return tab ? tabVisible(tab, usuario) : true;
}

const bodySchema = z.object({
  equipoId: z.number().int().positive(),
  nombre: z.string().trim().min(1).max(200),
  sector: z.string().trim().max(120).default(''),
  critica: z.boolean(),
});

// GET /api/mantenimiento-criticas — máquinas activas de Odoo (solo lectura) + cuáles están marcadas como críticas.
export const GET: APIRoute = async ({ locals }) => {
  if (!permitido(locals.usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    const [equipos, guardadas] = await Promise.all([getEquiposMantenimiento(), getCriticas()]);
    return { equipos, ...guardadas };
  });
};

// POST /api/mantenimiento-criticas — marca o desmarca una máquina como crítica ({ equipoId, nombre, sector, critica }).
export const POST: APIRoute = async ({ locals, request }) => {
  if (!permitido(locals.usuario)) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  return handleApiRoute(async () => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiValidationError('JSON inválido');
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    const { equipoId, nombre, sector, critica } = parsed.data;
    if (critica) await marcarCritica({ equipoId, nombre, sector }, locals.usuario!.username);
    else await desmarcarCritica(equipoId);
    return { guardado: true };
  });
};
