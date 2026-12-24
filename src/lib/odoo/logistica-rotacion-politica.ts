import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { COLCHONES_CATEG_IDS, LIVING_CATEG_IDS } from './oee';
import { getKanbanData } from './kanban';
import type { ProductoRotacion } from './logistica-rotacion';

/**
 * Política de reposición de cada producto de Logística > Rotación de stock. Solo lectura.
 *  - Kanban = producto de cualquier categoría, activo y vendible, sin la ruta MTO en Odoo. Todo lo demás es No Kanban.
 *  - Pedido pendiente = outgoing_qty de Odoo hoy (pedidos confirmados todavía no entregados). Sirve para partir el stock No Kanban en
 *    "con pedido" (lo que ya tiene dueño: debería salir) y "sin pedido" (stock que nadie compró: el objetivo comercial es llevarlo a 0).
 *  - Ideal (solo productos del tablero Kanban de colchones) = nivel máximo del Kanban, ya ajustado por capacidad. Faltante = lo que falta para llegar a ese ideal; diferencia = stock − ideal.
 */

/** Categoría "Reventa" de Odoo (la misma que usa Rotación). */
const REVENTA_CATEG_ID = 11;

export type FamiliaRotacion = 'sillones' | 'colchones' | 'reventa' | 'otros';

export interface PoliticaProducto {
  familia: FamiliaRotacion;
  kanban: boolean;
  /** Pedidos confirmados sin entregar, hoy. */
  pendiente: number;
  /** Stock que ya tiene pedido (min entre stock y pendiente). */
  stockConPedido: number;
  stockSinPedido: number;
  /** Nivel máximo Kanban (solo Kanban). */
  ideal: number | null;
  /** max(0, ideal − stock): cuánto falta para cubrir el ideal. */
  faltante: number | null;
  /** stock − ideal: positivo = sobre-stock, negativo = falta. */
  diferencia: number | null;
}

export type ProductoRotacionPolitica = ProductoRotacion & PoliticaProducto;

interface ProdRow extends Record<string, unknown> {
  id: number;
  categ_id: [number, string] | false;
  outgoing_qty: number;
  route_ids: number[];
  active: boolean;
  sale_ok: boolean;
}
interface CategRow extends Record<string, unknown> {
  id: number;
  parent_path: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export async function familiasDeCategorias(ids: number[]): Promise<Map<number, FamiliaRotacion>> {
  const out = new Map<number, FamiliaRotacion>();
  if (!ids.length) return out;
  const cats = await searchReadAll<CategRow>({ model: 'product.category', domain: [['id', 'in', ids]], fields: ['parent_path'] });
  for (const c of cats) {
    const camino = new Set(String(c.parent_path ?? '').split('/').filter(Boolean).map(Number));
    const tiene = (raices: number[]) => raices.some((r) => camino.has(r));
    out.set(c.id, tiene(LIVING_CATEG_IDS) ? 'sillones' : tiene(COLCHONES_CATEG_IDS) ? 'colchones' : camino.has(REVENTA_CATEG_ID) ? 'reventa' : 'otros');
  }
  return out;
}

async function calcular(productos: ProductoRotacion[]): Promise<ProductoRotacionPolitica[]> {
  if (!productos.length) return [];
  const ids = productos.map((p) => p.id);
  const filas: ProdRow[] = [];
  for (let i = 0; i < ids.length; i += 800) {
    filas.push(...(await searchReadAll<ProdRow>({ model: 'product.product', domain: [['id', 'in', ids.slice(i, i + 800)]], fields: ['categ_id', 'outgoing_qty', 'route_ids', 'active', 'sale_ok'], context: { active_test: false } })));
  }
  const fila = new Map(filas.map((f) => [f.id, f]));
  const familias = await familiasDeCategorias([...new Set(filas.flatMap((f) => (f.categ_id ? [f.categ_id[0]] : [])))]);
  const rutas = await searchReadAll<{ id: number; name: string } & Record<string, unknown>>({ model: 'stock.route', domain: [], fields: ['name'], context: { active_test: false } });
  const mto = new Set(rutas.filter((r) => /MTO|sobre pedido/i.test(r.name)).map((r) => r.id));
  // El tablero de colchones solo aporta el ideal. Si no responde (hoja o Odoo), no se rompe la pantalla: queda sin ideal.
  const kanban = new Map((await getKanbanData().catch(() => null))?.productos.map((p) => [p.id, p]) ?? []);

  return productos.map((p) => {
    const f = fila.get(p.id);
    const k = kanban.get(p.id);
    const pendiente = Math.max(0, Number(f?.outgoing_qty) || 0);
    const stockConPedido = Math.min(p.stock, pendiente);
    const ideal = k ? k.nivelMaximo : null;
    return {
      ...p,
      familia: (f?.categ_id ? familias.get(f.categ_id[0]) : undefined) ?? 'otros',
      kanban: !!f && f.active && f.sale_ok && !f.route_ids.some((r) => mto.has(r)),
      pendiente: r1(pendiente),
      stockConPedido: r1(stockConPedido),
      stockSinPedido: r1(p.stock - stockConPedido),
      ideal,
      faltante: ideal === null ? null : r1(Math.max(0, ideal - p.stock)),
      diferencia: ideal === null ? null : r1(p.stock - ideal),
    };
  });
}

/** Agrega la política (Kanban / No Kanban, familia, pedidos pendientes, ideal) a los productos del detalle de rotación. */
export function enriquecerConPolitica(productos: ProductoRotacion[]): Promise<ProductoRotacionPolitica[]> {
  // Los pedidos pendientes son los de hoy: se cachea poco para que la pantalla no quede desactualizada.
  return withTtlCache(`logistica:rotacion-politica-v2:${productos.length}:${productos.reduce((a, p) => a + p.id * 31 + Math.round(p.stock), 0)}`, 5 * 60_000, () => calcular(productos));
}
