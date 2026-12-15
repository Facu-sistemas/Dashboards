// Inventario y capital inmovilizado (escenarios MP): la foto de escenarios (umbrales de la política, consumo proyectado, ABC) con el
// stock, el costo y las OC en camino de Odoo de hoy. Solo lectura. Cada insumo se cruza por nombre o por la equivalencia confirmada por
// Compras (la misma tabla que usa el tablero Presupuesto MP). La lista de insumos la define Odoo (igual que Compras > Descargas): los de la foto
// que ya no están (archivados sin stock) se descartan y los que Odoo tiene de más entran como 'nv' (sin política).
import { getBaseInsumos } from './base-insumos';
import { ocsPendientes } from './aviso-quiebre-vivo';
import { indexar } from './presupuesto-mp-vivo';
import { filaNueva, recalcular, type FilaBase } from '@/lib/inventario-inmovilizado-calc';
import { leerDiscontinuados } from '@/lib/supabase/inventario-discontinuados';
import { leerEquivalencias } from '@/lib/supabase/presupuesto-mp-equivalencias';
import snapshot from '@/data/inventario-escenarios.json';

export const CACHE_PREFIX_INVENTARIO = 'base-insumos';

/** Producto de Reventa en Odoo (misma lista que Compras › Descargas > Reventa): sin política de inventario, solo stock y valor. */
export interface ReventaFila { nombre: string; categoria: string; stock: number; costo: number; valor: number; oc: number }

/** Insumo discontinuado: marcado a mano ('manual'), heredado del archivo de escenarios ('escenarios') o archivado en Odoo ('archivado'). */
export interface DiscontinuadoFila { sku: string; categoria: string; valor: number; origen: 'manual' | 'escenarios' | 'archivado' }

export interface InventarioInmovilizado {
  discontinuados: DiscontinuadoFila[];
  /** Los que no son discontinuados, para poder marcarlos (solo editores). */
  candidatos?: string[];
  puedeEditar?: boolean;
  tablaDisponible?: boolean;
  rows: FilaBase[];
  reventa: ReventaFila[];
  vivo: { generado: string; cruzados: number; total: number; sinCruce: string[]; nuevos: number; conOdoo: boolean };
}

export async function getInventarioInmovilizado(paraEditar = false): Promise<InventarioInmovilizado> {
  const cols = snapshot.cols as string[];
  const base = (snapshot.rows as unknown[][]).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])) as unknown as FilaBase);
  try {
    const [{ insumos, leidoEn }, eq, rev] = await Promise.all([getBaseInsumos(), leerEquivalencias(), getBaseInsumos('reventa')]);
    const dis = await leerDiscontinuados();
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
    const discontinuados: DiscontinuadoFila[] = [];
    const candidatos: string[] = [];
    for (const { b, p } of cruces) {
      if (!p) {
        sinCruce.push(b.s); // la foto lo tenía y Odoo ya no (archivado sin stock): deja de tomarse
        continue;
      }
      usados.add(p.productId);
      // Discontinuado: la marca manual manda; sin marca, el del archivo de escenarios o el archivado en Odoo.
      const manual = dis.mapa.get(b.s);
      const heredado: DiscontinuadoFila['origen'] | null = b.m === 'disc' ? 'escenarios' : !p.activo ? 'archivado' : null;
      const esDisc = manual ?? heredado !== null;
      const bb = esDisc ? { ...b, m: 'disc' as const } : b.m === 'disc' ? { ...b, m: '' as const } : b;
      const oc = (ocs.get(p.productId) ?? []).reduce((a: number, o: { u: number }) => a + o.u, 0);
      const fila = recalcular(bb, { stock: p.disponible, costo: p.costo, oc });
      rows.push(fila);
      if (esDisc) discontinuados.push({ sku: b.s, categoria: b.c, valor: fila.v, origen: manual !== undefined ? 'manual' : heredado! });
      else candidatos.push(b.s);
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
    const out: InventarioInmovilizado = { discontinuados: discontinuados.sort((a, b) => b.valor - a.valor), ...(paraEditar ? { candidatos: candidatos.sort((a, b) => a.localeCompare(b, 'es')), puedeEditar: true, tablaDisponible: dis.disponible } : {}), reventa, rows, vivo: { generado: leidoEn, cruzados: base.length - sinCruce.length, total: base.length, sinCruce, nuevos: nuevos.length, conOdoo: true } };
    return out;
  } catch (e) {
    console.error('[inventario-inmovilizado] no se pudo leer Odoo; se muestra la foto de escenarios', e);
    return { rows: base, reventa: [], discontinuados: [], vivo: { generado: new Date().toISOString(), cruzados: 0, total: base.length, sinCruce: [], nuevos: 0, conOdoo: false } };
  }
}
