import { getOdooConfig } from '@/lib/env';
import { OdooError } from './types';

/**
 * Tercer módulo del proyecto que escribe en Odoo, junto a `asistencia-write.ts` y `novedades-write.ts` — separado a propósito
 * de `client.ts`, que es de solo lectura. Autorizado por el usuario el 2026-12-23 SOLO para la pestaña Compras › «Mín/máx a
 * Odoo» (Marly, Jacqueline y dev): actualizar el mínimo, el máximo y el múltiplo de reglas de reabastecimiento que YA existen.
 *
 *  - Una sola operación: `write` sobre `stock.warehouse.orderpoint` con los campos product_min_qty, product_max_qty y qty_multiple.
 *  - No crea reglas, no borra nada, no cambia ubicación, ruta ni disparo (manual/automático).
 *  - Antes de escribir lee la regla y comprueba que sea del producto esperado; devuelve el valor anterior para guardarlo en el
 *    registro (Supabase `plan_compras_odoo_log`), que es el respaldo para deshacer. Rollback: docs/Rollback reglas de reabastecimiento desde la web.md
 */

interface JsonRpcResponse<T> {
  result?: T;
  error?: { message: string; data?: { message?: string } };
}

async function rpc<T>(url: string, service: string, method: string, args: unknown[]): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${url}/jsonrpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: 1 }),
      signal: AbortSignal.timeout(40_000),
    });
  } catch (err) {
    throw new OdooError(`Network error contacting Odoo at ${url}`, err);
  }
  if (!res.ok) throw new OdooError(`Odoo HTTP error ${res.status} ${res.statusText}`);
  const payload = (await res.json()) as JsonRpcResponse<T>;
  if (payload.error) throw new OdooError(`Odoo RPC error: ${payload.error.data?.message ?? payload.error.message}`, payload.error);
  if (payload.result === undefined) throw new OdooError('Odoo RPC returned no result');
  return payload.result;
}

let uidCache: Promise<number> | null = null;
async function getUid(): Promise<number> {
  const config = getOdooConfig();
  if (config.uid) return config.uid;
  if (!uidCache) {
    uidCache = rpc<number | false>(config.url, 'common', 'authenticate', [config.db, config.userEmail, config.apiKey, {}]).then((uid) => {
      if (!uid) {
        uidCache = null;
        throw new OdooError('Odoo authentication failed: invalid DB, email, or API key');
      }
      return uid;
    });
  }
  return uidCache;
}

async function call<T>(model: string, method: 'read' | 'write', args: unknown[]): Promise<T> {
  const config = getOdooConfig();
  const uid = await getUid();
  return rpc<T>(config.url, 'object', 'execute_kw', [config.db, uid, config.apiKey, model, method, args, { context: { lang: 'es_AR' } }]);
}

export interface ValoresRegla {
  min: number;
  max: number;
  multiplo: number;
}

export interface CambioRegla {
  orderpointId: number;
  productId: number;
  nuevo: ValoresRegla;
  /** Si viene, la regla tiene que tener HOY estos valores (para deshacer: no pisar algo que alguien cambió después). */
  esperado?: ValoresRegla;
}

export interface ResultadoRegla {
  orderpointId: number;
  productId: number;
  ok: boolean;
  antes: ValoresRegla | null;
  despues: ValoresRegla | null;
  error: string | null;
}

type OpRead = { id: number; product_id: [number, string] | false; product_min_qty: number; product_max_qty: number; qty_multiple: number; active: boolean };

const r2 = (x: number) => Math.round(x * 100) / 100;
const igual = (a: ValoresRegla, b: ValoresRegla) => Math.abs(a.min - b.min) < 0.01 && Math.abs(a.max - b.max) < 0.01 && Math.abs(a.multiplo - b.multiplo) < 0.01;

/** Valida y redondea a 2 decimales: mínimo ≥ 0, máximo ≥ mínimo, múltiplo > 0 (1 = sin múltiplo). */
export function normalizarValores(v: ValoresRegla): ValoresRegla {
  const min = r2(v.min);
  const max = r2(v.max);
  const multiplo = r2(v.multiplo);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(multiplo)) throw new Error('Valores no numéricos');
  if (min < 0) throw new Error('El mínimo no puede ser negativo');
  if (max < min) throw new Error('El máximo no puede ser menor que el mínimo');
  if (multiplo <= 0) throw new Error('El múltiplo tiene que ser mayor que cero');
  return { min, max, multiplo };
}

/** Escribe cada cambio por separado: si uno falla, los demás siguen y el resultado dice cuál falló. */
export async function actualizarReglas(cambios: CambioRegla[]): Promise<ResultadoRegla[]> {
  if (!cambios.length) return [];
  const ids = [...new Set(cambios.map((c) => c.orderpointId))];
  const actuales = await call<OpRead[]>('stock.warehouse.orderpoint', 'read', [ids, ['product_id', 'product_min_qty', 'product_max_qty', 'qty_multiple', 'active']]);
  const porId = new Map(actuales.map((o) => [o.id, o]));
  const uno = async (c: CambioRegla): Promise<ResultadoRegla> => {
    const base = { orderpointId: c.orderpointId, productId: c.productId };
    const op = porId.get(c.orderpointId);
    if (!op || !op.active) return { ...base, ok: false, antes: null, despues: null, error: 'La regla ya no existe o está archivada en Odoo' };
    if (!op.product_id || op.product_id[0] !== c.productId) return { ...base, ok: false, antes: null, despues: null, error: 'La regla es de otro producto' };
    const antes: ValoresRegla = { min: op.product_min_qty, max: op.product_max_qty, multiplo: op.qty_multiple };
    if (c.esperado && !igual(antes, c.esperado)) return { ...base, ok: false, antes, despues: null, error: 'Alguien la cambió en Odoo después de este envío: no se toca' };
    let nuevo: ValoresRegla;
    try { nuevo = normalizarValores(c.nuevo); } catch (e) { return { ...base, ok: false, antes, despues: null, error: (e as Error).message }; }
    try {
      await call<boolean>('stock.warehouse.orderpoint', 'write', [[c.orderpointId], { product_min_qty: nuevo.min, product_max_qty: nuevo.max, qty_multiple: nuevo.multiplo }]);
      return { ...base, ok: true, antes, despues: nuevo, error: null };
    } catch (e) {
      return { ...base, ok: false, antes, despues: null, error: e instanceof OdooError ? e.message.replace(/^Odoo RPC error: /, '') : 'Error desconocido' };
    }
  };
  // De a 5 a la vez: cada regla tiene valores distintos (un write por regla) y un envío grande no puede pasar el tope de 60 s de Vercel.
  const out: ResultadoRegla[] = new Array(cambios.length);
  let siguiente = 0;
  const worker = async () => { for (;;) { const i = siguiente++; if (i >= cambios.length) return; out[i] = await uno(cambios[i]!); } };
  await Promise.all(Array.from({ length: Math.min(5, cambios.length) }, worker));
  return out;
}
