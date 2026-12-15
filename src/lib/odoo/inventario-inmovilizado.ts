// Inventario y capital inmovilizado (escenarios MP): la foto de escenarios (umbrales de la política, consumo proyectado, ABC) con el
// stock, el costo y las OC en camino de Odoo de hoy. Solo lectura. Cada insumo se cruza por nombre o por la equivalencia confirmada por
// Compras (la misma tabla que usa el tablero Presupuesto MP). La lista de insumos la define Odoo (igual que Compras > Descargas): los de la foto
// que ya no están (archivados sin stock) se descartan y los que Odoo tiene de más entran como 'nv' (sin política).
import { getBaseInsumos } from './base-insumos';
import { ocsPendientes } from './aviso-quiebre-vivo';
import { indexar } from './presupuesto-mp-vivo';
import { filaNueva, recalcular, type FilaBase } from '@/lib/inventario-inmovilizado-calc';
import { leerEquivalencias } from '@/lib/supabase/presupuesto-mp-equivalencias';
import snapshot from '@/data/inventario-escenarios.json';

export const CACHE_PREFIX_INVENTARIO = 'base-insumos';

/** Producto de Reventa en Odoo (misma lista que Compras › Descargas > Reventa): sin política de inventario, solo stock y valor. */
export interface ReventaFila { nombre: string; categoria: string; stock: number; costo: number; valor: number; oc: number }

export interface InventarioInmovilizado {
  rows: FilaBase[];
  reventa: ReventaFila[];
  vivo: { generado: string; cruzados: number; total: number; sinCruce: string[]; nuevos: number; conOdoo: boolean };
}

export async function getInventarioInmovilizado(): Promise<InventarioInmovilizado> {
  const cols = snapshot.cols as string[];
  const base = (snapshot.rows as unknown[][]).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])) as unknown as FilaBase);
  try {
    const [{ insumos, leidoEn }, eq, rev] = await Promise.all([getBaseInsumos(), leerEquivalencias(), getBaseInsumos('reventa')]);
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
    const usados = new Set<number>();
    const rows: FilaBase[] = [];
    for (const { b, p } of cruces) {
      if (!p) {
        sinCruce.push(b.s); // la foto lo tenía y Odoo ya no (archivado sin stock): deja de tomarse
        continue;
      }
      usados.add(p.productId);
      const oc = (ocs.get(p.productId) ?? []).reduce((a: number, o: { u: number }) => a + o.u, 0);
      rows.push(recalcular(b, { stock: p.disponible, costo: p.costo, oc }));
    }
    // La lista manda Odoo (misma que Compras > Descargas: Materia Prima activa + archivada con stock): lo que la foto no tenía entra sin política.
    const nuevos = insumos.filter((i) => !usados.has(i.productId) && i.disponible > 1e-9);
    const ocsNuevos = nuevos.length ? await ocsPendientes(nuevos.map((i) => i.productId)) : new Map();
    for (const i of nuevos) {
      const oc = (ocsNuevos.get(i.productId) ?? []).reduce((a: number, o: { u: number }) => a + o.u, 0);
      rows.push(recalcular(filaNueva(i.nombre, i.categoria.split(' / ').pop() ?? ''), { stock: i.disponible, costo: i.costo, oc }));
    }
    const revCon = rev.insumos.filter((i) => i.disponible > 1e-9);
    const ocsRev = revCon.length ? await ocsPendientes(revCon.map((i) => i.productId)) : new Map();
    const reventa: ReventaFila[] = revCon
      .map((i) => ({
        nombre: i.nombre,
        categoria: i.categoria.split(' / ').slice(1).join(' / ') || i.categoria,
        stock: i.disponible,
        costo: i.costo,
        valor: i.disponible * i.costo,
        oc: (ocsRev.get(i.productId) ?? []).reduce((a: number, o: { u: number }) => a + o.u, 0),
      }))
      .sort((x, y) => y.valor - x.valor);
    const out: InventarioInmovilizado = { reventa, rows, vivo: { generado: leidoEn, cruzados: base.length - sinCruce.length, total: base.length, sinCruce, nuevos: nuevos.length, conOdoo: true } };
    return out;
  } catch (e) {
    console.error('[inventario-inmovilizado] no se pudo leer Odoo; se muestra la foto de escenarios', e);
    return { rows: base, reventa: [], vivo: { generado: new Date().toISOString(), cruzados: 0, total: base.length, sinCruce: [], nuevos: 0, conOdoo: false } };
  }
}
