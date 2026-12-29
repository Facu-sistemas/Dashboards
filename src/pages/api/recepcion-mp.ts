import type { APIRoute } from 'astro';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { codigoBarrasPorNombre } from '@/lib/odoo/recepcion-mp';
import { recepcionSchema } from '@/lib/recepcion-mp';
import { RecepcionSheetError, guardarRecepcion, leerMaestros } from '@/lib/recepcion-sheet';

export const prerender = false;

const responder = async (locals: App.Locals, fn: () => Promise<unknown>) => {
  if (!locals.usuario?.areasPermitidas.includes('almacen')) return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  try {
    const data = await fn();
    return jsonResponse({ ok: true, data });
  } catch (e) {
    if (e instanceof RecepcionSheetError) return jsonResponse({ ok: false, error: e.message }, { status: 502 });
    return handleApiRoute(() => Promise.reject(e));
  }
};

// GET /api/recepcion-mp — proveedores, insumos y responsables de la hoja, para los buscadores.
export const GET: APIRoute = ({ locals }) => responder(locals, leerMaestros);

// POST /api/recepcion-mp — agrega una fila en INGRESOS.
export const POST: APIRoute = ({ locals, request }) =>
  responder(locals, async () => {
    const parsed = recepcionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiValidationError([...new Set(parsed.error.issues.map((i) => i.message))].slice(0, 3).join('. '));
    // El código de barras es solo para la etiqueta: si Odoo falla, la recepción se guarda igual (queda sin definir).
    const [guardada, codigoBarras] = await Promise.all([
      guardarRecepcion(parsed.data),
      codigoBarrasPorNombre(parsed.data.producto).catch((e) => {
        console.error('[recepcion-mp] código de barras', e instanceof Error ? e.message : e);
        return undefined;
      }),
    ]);
    return { ...guardada, codigoBarras };
  });
