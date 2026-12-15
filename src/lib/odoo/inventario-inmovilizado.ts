// Inventario y capital inmovilizado (escenarios MP): la foto de escenarios (umbrales de la política, consumo proyectado, ABC) con el
// stock, el costo y las OC en camino de Odoo de hoy. Solo lectura. Cada insumo se cruza por nombre o por la equivalencia confirmada por
// Compras (la misma tabla que usa el tablero Presupuesto MP); los que no cruzan quedan con los valores de la foto.
import { getBaseInsumos } from './base-insumos';
import { ocsPendientes } from './aviso-quiebre-vivo';
import { indexar, parecido, plano, tokens } from './presupuesto-mp-vivo';
import { recalcular, type FilaBase } from '@/lib/inventario-inmovilizado-calc';
import { leerEquivalencias } from '@/lib/supabase/presupuesto-mp-equivalencias';
import snapshot from '@/data/inventario-escenarios.json';

export const CACHE_PREFIX_INVENTARIO = 'base-insumos';

export interface CandidatoInv { productId: number; nombre: string; disponible: number; costo: number; categoria: string }
export interface EditorInv {
  /** Insumos de la foto sin cruce y sin equivalencia confirmada, con los productos de Odoo más parecidos. */
  pendientes: { sku: string; categoria: string; consumoAnual: number; candidatos: CandidatoInv[] }[];
  /** Equivalencias ya confirmadas por Compras (productId 0 = ya no existe). */
  confirmadas: { sku: string; productId: number; nombre: string | null }[];
  productos: CandidatoInv[];
}

export interface InventarioInmovilizado {
  rows: FilaBase[];
  puedeEditar?: boolean;
  editor?: EditorInv;
  vivo: { generado: string; cruzados: number; total: number; sinCruce: string[]; conOdoo: boolean };
}

export async function getInventarioInmovilizado(paraEditar = false): Promise<InventarioInmovilizado> {
  const cols = snapshot.cols as string[];
  const base = (snapshot.rows as unknown[][]).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])) as unknown as FilaBase);
  try {
    const [{ insumos, leidoEn }, eq] = await Promise.all([getBaseInsumos(), leerEquivalencias()]);
    const porNombre = indexar(insumos);
    const porId = new Map(insumos.map((i) => [i.productId, i]));
    const buscar = (sku: string) => {
      const e = eq.mapa.get(sku);
      if (e !== undefined) return e > 0 ? porId.get(e) : undefined; // 0 = ya no existe
      return porNombre(sku);
    };
    const cruces = base.map((b) => ({ b, p: buscar(b.s) }));
    const ids = [...new Set(cruces.flatMap((c) => (c.p ? [c.p.productId] : [])))];
    const ocs = ids.length ? await ocsPendientes(ids) : new Map();
    const sinCruce: string[] = [];
    const rows = cruces.map(({ b, p }) => {
      if (!p) {
        sinCruce.push(b.s);
        return b;
      }
      const oc = (ocs.get(p.productId) ?? []).reduce((a: number, o: { u: number }) => a + o.u, 0);
      return recalcular(b, { stock: p.disponible, costo: p.costo, oc });
    });
    const out: InventarioInmovilizado = { rows, vivo: { generado: leidoEn, cruzados: base.length - sinCruce.length, total: base.length, sinCruce, conOdoo: true } };
    if (paraEditar) {
      const cand = (i: (typeof insumos)[number]): CandidatoInv => ({ productId: i.productId, nombre: i.nombre, disponible: Math.round(i.disponible * 100) / 100, costo: i.costo, categoria: i.categoria });
      const fila = new Map(base.map((b) => [b.s, b]));
      out.puedeEditar = true;
      out.editor = {
        pendientes: sinCruce
          .filter((sku) => !eq.mapa.has(sku))
          .map((sku) => {
            const b = fila.get(sku)!;
            const t = tokens(sku);
            const candidatos = insumos
              .map((i) => ({ i, p: parecido(t, tokens(i.nombre)) + (plano(i.categoria).endsWith(plano(b.c)) ? 0.1 : 0) }))
              .filter((x) => x.p >= 0.25)
              .sort((a, c) => c.p - a.p)
              .slice(0, 6)
              .map(({ i }) => cand(i));
            return { sku, categoria: b.c, consumoAnual: b.cr, candidatos };
          })
          .sort((a, c) => c.consumoAnual - a.consumoAnual),
        confirmadas: [...eq.mapa.entries()]
          .filter(([sku]) => fila.has(sku))
          .map(([sku, productId]) => ({ sku, productId, nombre: productId > 0 ? porId.get(productId)?.nombre ?? null : null })),
        productos: insumos.map(cand),
      };
    }
    return out;
  } catch (e) {
    console.error('[inventario-inmovilizado] no se pudo leer Odoo; se muestra la foto de escenarios', e);
    return { rows: base, vivo: { generado: new Date().toISOString(), cruzados: 0, total: base.length, sinCruce: [], conOdoo: false } };
  }
}
