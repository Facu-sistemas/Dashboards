import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { invalidateByPrefix } from '@/lib/cache';
import { editarPlanCompras } from '@/lib/compras-editores';
import { CACHE_PREFIX_PLAN_COMPRAS, getPlanComprasMp } from '@/lib/odoo/plan-compras-mp';
import { leerReglasOdoo } from '@/lib/odoo/reglas-reabastecimiento';
import { actualizarReglas, type CambioRegla } from '@/lib/odoo/reabastecimiento-write';
import { leerCambios, leerLote, marcarDeshecho, registrarCambios } from '@/lib/supabase/plan-compras-politica';
import type { FilaExcepcion, FilaInsumo, Fuente, PlanMes, ReglaOdoo } from '@/lib/plan-compras-mp-tipos';

export const prerender = false;

const MAX_POR_ENVIO = 120;

export interface FilaReabastecimiento {
  productId: number;
  nombre: string;
  categoria: string;
  clase: FilaInsumo['clase'];
  estado: FilaInsumo['estado'];
  abastecimiento: string;
  proveedor: string;
  stock: number;
  ocEnCamino: number;
  consumoMes: number;
  /** La cuenta del consumo del mes, para el hover. */
  fuenteConsumo: Fuente;
  /** Unidad de medida de Odoo (para mostrar el lote y el múltiplo). */
  unidad: string;
  /** Mínimo por compra (lote) y múltiplo, 0 si no hay. */
  lote: number;
  multiplo: number;
  propuesto: { min: number; max: number; multiplo: number };
  odoo: ReglaOdoo | null;
  exportable: boolean;
  motivoNoExportable: string;
  fuentes: FilaInsumo['fuentes'];
  excepcion: string | null;
  leadTimeReal: FilaInsumo['leadTimeReal'];
  leadTimeDias: number;
  /** Datos para abrir el formulario de caso especial (excepción) desde esta pestaña. */
  paraExcepcion: FilaExcepcion;
}

export interface EnvioOdoo {
  lote: string;
  usuario: string;
  fecha: string;
  reglas: number;
  deshechas: number;
  detalle: { nombre: string; antes: { min: number; max: number; multiplo: number }; despues: { min: number; max: number; multiplo: number }; deshecho: boolean }[];
}

const propuestoDe = (f: FilaInsumo) => ({ min: Math.round(f.minimo * 100) / 100, max: Math.round(f.maximo * 100) / 100, multiplo: f.multiplo > 0 ? Math.round(f.multiplo * 100) / 100 : 1 });

const num = (x: number, dec = 2) => x.toLocaleString('es-AR', { maximumFractionDigits: dec });

/** Consumo proyectado del mes que viene = coeficiente × driver del mes (la misma cuenta del motor del plan). */
function fuenteConsumo(f: FilaInsumo, mes: PlanMes | undefined): Fuente {
  const consumo = f.consumo[1] ?? 0;
  const de = f.fuentes.coeficiente.de;
  if (!mes) return { de, detalle: 'Sin plan para el mes que viene.' };
  if (!(f.coeficiente > 0)) return { de, detalle: `Consumo proyectado de ${mes.etiqueta}: ${num(consumo)}. El insumo no tiene coeficiente de consumo.` };
  const plan = 'plan de Equipo de gestión en Odoo';
  const DRIVERS: Record<string, [number, string]> = {
    'Prod Colchones': [mes.produccionColchones, `colchones a producir (${plan})`],
    'Prod Sillones': [mes.produccionSillones, `sillones a producir (${plan})`],
    'Prod Total': [mes.produccionColchones + mes.produccionSillones, `colchones + sillones a producir (${plan})`],
    Mes: [1, 'mes (cantidad fija por mes, no depende del plan de producción)'],
  };
  // Los demás drivers (Sommier, EPS…) no viajan con el plan: su valor del mes sale de la misma cuenta al revés.
  const [cantidad, texto] = DRIVERS[f.driver] ?? [consumo / f.coeficiente, `del driver «${f.driver}»`];
  const teorico = f.coeficiente * cantidad;
  const tope = teorico - consumo > 0.01 ? ` = ${num(teorico)}, pero queda en ${num(consumo)}: es un insumo a agotar y no se proyecta más que el stock y las OC en camino que quedan` : ` = ${num(consumo)}`;
  return { de, detalle: `Consumo proyectado de ${mes.etiqueta} = coeficiente ${num(f.coeficiente, 6)} × ${num(cantidad, f.driver in DRIVERS ? 2 : 1)} ${texto}${tope}.\nCoeficiente: ${f.fuentes.coeficiente.detalle}` };
}

/** Después de escribir: la próxima lectura trae las reglas nuevas (y el plan, que usa el múltiplo de Odoo). */
const limpiarCache = () => { invalidateByPrefix('search_read::'); invalidateByPrefix(CACHE_PREFIX_PLAN_COMPRAS); };

// GET /api/plan-compras-reabastecimiento — mín/máx propuesto por el plan vs la regla de Odoo de hoy, y los últimos envíos. Solo Marly, Jacqueline y dev.
export const GET: APIRoute = async ({ locals }) => {
  if (!editarPlanCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'Solo Marly, Jacqueline o dev' }, { status: 403 });
  return handleApiRoute(async () => {
    const plan = await getPlanComprasMp();
    // Las reglas se leen en el momento (no las del cálculo del plan, que se guarda 10 min): lo que se ve es lo que hay hoy en Odoo.
    const reglas = await leerReglasOdoo(plan.filas.map((f) => f.productId));
    const filas: FilaReabastecimiento[] = plan.filas
      .filter((f) => f.clase !== 'Sin consumo' || reglas.has(f.productId))
      .map((f) => ({
        productId: f.productId,
        nombre: f.nombre,
        categoria: f.categoria,
        clase: f.clase,
        estado: f.estado,
        abastecimiento: f.abastecimiento,
        proveedor: f.proveedor,
        stock: f.stock,
        ocEnCamino: f.ocEnCamino,
        consumoMes: f.consumo[1] ?? 0,
        fuenteConsumo: fuenteConsumo(f, plan.meses[1]),
        unidad: f.unidad,
        lote: f.minimoCompra,
        multiplo: f.multiplo,
        propuesto: propuestoDe(f),
        odoo: reglas.get(f.productId) ?? null,
        exportable: f.exportable && reglas.has(f.productId),
        motivoNoExportable: f.exportable && !reglas.has(f.productId) ? 'No tiene regla de reabastecimiento en Odoo: crearla primero en Odoo.' : f.motivoNoExportable,
        fuentes: f.fuentes,
        excepcion: f.excepcion?.motivo ?? null,
        leadTimeReal: f.leadTimeReal,
        leadTimeDias: f.leadTimeDias,
        paraExcepcion: {
          productId: f.productId, nombre: f.nombre, clase: f.clase, excepcion: f.excepcion, leadTimeDias: f.leadTimeDias, seguridadSemanas: f.seguridadSemanas,
          multiplo: f.multiplo, minimoCompra: f.minimoCompra, coeficiente: f.coeficiente, minimo: f.minimo, maximo: f.maximo, fuentes: f.fuentes,
          leadTimeReal: f.leadTimeReal, reglaOdoo: reglas.get(f.productId) ?? null,
        },
      }));
    const log = await leerCambios();
    const porLote = new Map<string, EnvioOdoo>();
    for (const r of log.filas) {
      const e = porLote.get(r.lote) ?? { lote: r.lote, usuario: r.usuario, fecha: r.creadoEn, reglas: 0, deshechas: 0, detalle: [] };
      e.reglas++;
      if (r.deshechoEn) e.deshechas++;
      e.detalle.push({ nombre: r.nombre, antes: r.antes, despues: r.despues, deshecho: !!r.deshechoEn });
      porLote.set(r.lote, e);
    }
    return { generado: plan.generado, filas, envios: [...porLote.values()].slice(0, 15), registroDisponible: log.disponible, historia: plan.historia.meses, meses: plan.meses.map((m) => m.etiqueta) };
  });
};

// POST /api/plan-compras-reabastecimiento — solo Marly, Jacqueline y dev.
//   { accion: 'aplicar', productIds: number[] }   → escribe en Odoo el mín/máx/múltiplo propuesto de esos productos (máx. 120 por envío)
//   { accion: 'deshacer', lote: string }          → vuelve esas reglas al valor anterior (las que nadie tocó después)
export const POST: APIRoute = async ({ locals, request }) => {
  if (!editarPlanCompras(locals.usuario)) return jsonResponse({ ok: false, error: 'Solo Marly, Jacqueline o dev pueden cambiar las reglas de Odoo' }, { status: 403 });
  return handleApiRoute(async () => {
    const b = (await request.json().catch(() => null)) as { accion?: unknown; productIds?: unknown; lote?: unknown } | null;
    const usuario = locals.usuario!.username;
    const registro = await leerCambios(1);
    if (!registro.disponible) throw new ApiValidationError('Falta crear las tablas en Supabase (docs/plan-compras-politica.sql): sin el registro no se puede deshacer, así que no se manda nada a Odoo.');

    if (b?.accion === 'aplicar') {
      const ids = Array.isArray(b.productIds) ? [...new Set(b.productIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
      if (!ids.length) throw new ApiValidationError('Elegí al menos un producto');
      if (ids.length > MAX_POR_ENVIO) throw new ApiValidationError(`Máximo ${MAX_POR_ENVIO} productos por envío`);
      const plan = await getPlanComprasMp();
      const porId = new Map(plan.filas.map((f) => [f.productId, f]));
      const reglas = await leerReglasOdoo(ids);
      const cambios: CambioRegla[] = [];
      const rechazados: { productId: number; nombre: string; error: string }[] = [];
      for (const id of ids) {
        const f = porId.get(id);
        const r = reglas.get(id);
        if (!f) { rechazados.push({ productId: id, nombre: String(id), error: 'No está en el plan' }); continue; }
        if (!f.exportable || !r) { rechazados.push({ productId: id, nombre: f.nombre, error: r ? f.motivoNoExportable : 'Sin regla de reabastecimiento en Odoo' }); continue; }
        cambios.push({ orderpointId: r.id, productId: id, nuevo: propuestoDe(f) });
      }
      const res = await actualizarReglas(cambios);
      const lote = randomUUID();
      const ok = res.filter((r) => r.ok && r.antes && r.despues);
      try {
        await registrarCambios(ok.map((r) => ({ lote, orderpointId: r.orderpointId, productId: r.productId, nombre: porId.get(r.productId)?.nombre ?? String(r.productId), antes: r.antes!, despues: r.despues!, usuario })));
      } catch (e) {
        // Lo escrito en Odoo ya quedó: se devuelve el antes/después para que no se pierda el respaldo.
        console.error('[plan-compras-reabastecimiento] no se pudo guardar el registro', e, JSON.stringify(ok));
        limpiarCache();
        return { lote: null, actualizadas: ok.length, avisoRegistro: 'Se escribió en Odoo pero NO se pudo guardar el registro para deshacer. Anotá estos valores anteriores.', respaldo: ok, errores: [...rechazados, ...res.filter((r) => !r.ok).map((r) => ({ productId: r.productId, nombre: porId.get(r.productId)?.nombre ?? '', error: r.error ?? '' }))] };
      }
      limpiarCache();
      return {
        lote: ok.length ? lote : null,
        actualizadas: ok.length,
        errores: [...rechazados, ...res.filter((r) => !r.ok).map((r) => ({ productId: r.productId, nombre: porId.get(r.productId)?.nombre ?? '', error: r.error ?? '' }))],
      };
    }

    if (b?.accion === 'deshacer') {
      const lote = typeof b.lote === 'string' && /^[0-9a-f-]{36}$/i.test(b.lote) ? b.lote : '';
      if (!lote) throw new ApiValidationError('Envío inválido');
      const filas = (await leerLote(lote)).filter((r) => !r.deshechoEn);
      if (!filas.length) throw new ApiValidationError('Ese envío ya estaba deshecho');
      const res = await actualizarReglas(filas.map((r) => ({ orderpointId: r.orderpointId, productId: r.productId, nuevo: r.antes, esperado: r.despues })));
      const okIds = filas.filter((_, i) => res[i]?.ok).map((r) => r.id);
      await marcarDeshecho(okIds, usuario);
      limpiarCache();
      return { deshechas: okIds.length, errores: filas.map((r, i) => ({ nombre: r.nombre, error: res[i]?.ok ? '' : res[i]?.error ?? '' })).filter((e) => e.error) };
    }

    throw new ApiValidationError('Acción desconocida');
  });
};
