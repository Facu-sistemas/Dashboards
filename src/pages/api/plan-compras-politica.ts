import type { APIRoute } from 'astro';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { editarPlanCompras } from '@/lib/compras-editores';
import { getBaseInsumos } from '@/lib/odoo/base-insumos';
import { CACHE_PREFIX_PLAN_COMPRAS } from '@/lib/odoo/plan-compras-mp';
import { borrarExcepcion, guardarExcepcion, guardarParametros, normalizarParametros } from '@/lib/supabase/plan-compras-politica';
import { ABASTECIMIENTOS, type ParametrosPolitica } from '@/lib/plan-compras-mp-tipos';

export const prerender = false;

const numero = (v: unknown, campo: string, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) throw new ApiValidationError(`${campo}: tiene que ser un número entre ${min} y ${max}`);
  return n;
};
const opcional = (v: unknown, campo: string, min: number, max: number): number | null => (v === null || v === undefined || v === '' ? null : numero(v, campo, min, max));

function validarParametros(raw: unknown): ParametrosPolitica {
  const r = (raw ?? {}) as Record<string, unknown>;
  const lt = (r.leadTimeDias ?? {}) as Record<string, unknown>;
  const seg = (r.seguridadSemanas ?? {}) as Record<string, Record<string, unknown>>;
  const out = normalizarParametros({});
  for (const a of ABASTECIMIENTOS) {
    out.leadTimeDias[a] = numero(lt[a], `Lead time ${a}`, 0, 730);
    for (const c of ['A', 'B', 'C'] as const) out.seguridadSemanas[a][c] = numero(seg[a]?.[c], `Seguridad ${a} ${c}`, 0, 52);
  }
  out.claseAHasta = numero(r.claseAHasta, 'Corte de la clase A', 0.05, 0.99);
  out.claseBHasta = numero(r.claseBHasta, 'Corte de la clase B', 0.05, 1);
  if (out.claseBHasta <= out.claseAHasta) throw new ApiValidationError('El corte de la clase B tiene que ser mayor que el de la A');
  out.mesesHistoria = Math.round(numero(r.mesesHistoria, 'Meses de historia', 1, 12));
  out.leadTimeDesdeOdoo = r.leadTimeDesdeOdoo !== false;
  out.pocketPorMes = numero(r.pocketPorMes, 'Pocket por mes', 0, 1e6);
  out.epsPorSemana = numero(r.epsPorSemana, 'EPS por semana', 0, 1e6);
  out.pctSommier = numero(r.pctSommier, '% de sommier', 0, 1);
  out.metrosTelaPorSillon = numero(r.metrosTelaPorSillon, 'Metros de tela por sillón', 0, 1000);
  return out;
}

// POST /api/plan-compras-politica — solo Marly, Jacqueline y dev.
//   { accion: 'parametros', datos }                → guarda la política (lead time, seguridad, ABC, meses de historia, drivers pocket/EPS/sommier/tela)
//   { accion: 'excepcion', excepcion }             → guarda la excepción de un insumo (motivo obligatorio)
//   { accion: 'borrar-excepcion', productId }      → la borra (vuelve a la regla general)
export const POST: APIRoute = async ({ locals, request }) => {
  if (!editarPlanCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'Solo Marly, Jacqueline o dev pueden editar la política' }, { status: 403 });
  return handleApiRoute(async () => {
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const usuario = locals.usuario!.username;
    if (b?.accion === 'parametros') {
      await guardarParametros(validarParametros(b.datos), usuario);
    } else if (b?.accion === 'excepcion') {
      const x = (b.excepcion ?? {}) as Record<string, unknown>;
      const productId = Number(x.productId);
      if (!Number.isInteger(productId) || productId <= 0) throw new ApiValidationError('Insumo inválido');
      const { insumos } = await getBaseInsumos('todo');
      const insumo = insumos.find((i) => i.productId === productId);
      if (!insumo) throw new ApiValidationError('Ese producto no está en los insumos de Odoo');
      const motivo = typeof x.motivo === 'string' ? x.motivo.trim() : '';
      if (motivo.length < 3 || motivo.length > 500) throw new ApiValidationError('Contá el motivo de la excepción (entre 3 y 500 letras): es lo que ven los demás en el hover');
      const clase: 'A' | 'B' | 'C' | null = x.claseFija === 'A' || x.claseFija === 'B' || x.claseFija === 'C' ? x.claseFija : null;
      const exc = {
        productId,
        nombre: insumo.nombre,
        leadTimeDias: opcional(x.leadTimeDias, 'Lead time', 0, 730),
        seguridadSemanas: opcional(x.seguridadSemanas, 'Semanas de seguridad', 0, 52),
        claseFija: clase,
        multiplo: opcional(x.multiplo, 'Múltiplo', 0.0001, 1e9),
        minimoCompra: opcional(x.minimoCompra, 'Mínimo por compra', 0, 1e9),
        coeficiente: opcional(x.coeficiente, 'Coeficiente', 0, 1e9),
        minFijo: opcional(x.minFijo, 'Mínimo fijo', 0, 1e9),
        maxFijo: opcional(x.maxFijo, 'Máximo fijo', 0, 1e9),
        noExportar: x.noExportar === true,
        motivo,
      };
      if (exc.minFijo !== null && exc.maxFijo !== null && exc.maxFijo < exc.minFijo) throw new ApiValidationError('El máximo fijo no puede ser menor que el mínimo fijo');
      const algo = [exc.leadTimeDias, exc.seguridadSemanas, exc.claseFija, exc.multiplo, exc.minimoCompra, exc.coeficiente, exc.minFijo, exc.maxFijo].some((v) => v !== null) || exc.noExportar;
      if (!algo) throw new ApiValidationError('Cargá al menos un dato distinto (o tildá «No mandar a Odoo»)');
      await guardarExcepcion(exc, usuario);
    } else if (b?.accion === 'borrar-excepcion') {
      const productId = Number(b.productId);
      if (!Number.isInteger(productId) || productId <= 0) throw new ApiValidationError('Insumo inválido');
      await borrarExcepcion(productId);
    } else {
      throw new ApiValidationError('Acción desconocida');
    }
    // El plan se recalcula con la política nueva en la próxima lectura.
    invalidateByPrefix(CACHE_PREFIX_PLAN_COMPRAS);
    return { guardado: true };
  });
};
