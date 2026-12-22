import type { APIRoute } from 'astro';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { getEmpleadosActivos } from '@/lib/odoo/employees';

export const prerender = false;

// GET /api/tablero-central-personas — nombres de empleados activos de Odoo, para elegir el responsable de una acción. Solo lectura.
export const GET: APIRoute = async ({ locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('tablero-central')) return jsonResponse({ ok: false, error: 'No tenés acceso al Tablero central' }, { status: 403 });
  return handleApiRoute(async () => {
    const lista = await getEmpleadosActivos();
    const vistos = new Set<string>();
    const personas: { nombre: string; departamento: string | null }[] = [];
    for (const e of lista) {
      const clave = e.nombre.trim().toLowerCase();
      if (!clave || vistos.has(clave)) continue;
      vistos.add(clave);
      personas.push({ nombre: e.nombre.trim(), departamento: e.departamento });
    }
    return { personas };
  });
};
