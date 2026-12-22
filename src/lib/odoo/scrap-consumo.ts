import { readGroup } from './client';
import type { OdooDomain, OdooReadGroupResult } from './types';
import { TIPOS_POLIESTER, type ConsumoMaderaDia, type PesosPlacas } from '@/lib/scrap-sheets';

/**
 * Consumo de materiales para el tablero de Scrap, sacado del Historial de movimientos de Odoo (solo lectura):
 * lo que sale de las ubicaciones de planta hacia Producción, menos lo que vuelve de Producción (devoluciones de sobrante).
 *  - Poliéster: categoría «PI / Block Espuma» (id 26), en kg, por mes. El producto se agrupa por tipo según su nombre (ver TIPO_DE_PRODUCTO).
 *  - Madera: categoría «Materia Prima / Madera» (id 32), por día. Los listones ya vienen en pie² (unidad de medida ft²); las placas
 *    (chapadur, MDF 15 y MDF 9) vienen en m² y se pasan a kg con los kg por m² de la hoja de madera.
 */
const CATEG_POLIESTER = 26;
const CATEG_MADERA = 32;
/** Los movimientos se miden desde esta fecha (el tablero no mira más atrás). */
const DESDE = '2026-01-01 03:00:00';

/** Nombre del producto de Odoo → tipo de la hoja de poliéster. Los que no figuran (Celeste, Blanco, Verde, Lila…) no tienen desperdicio en la hoja. */
export const TIPO_DE_PRODUCTO: { tipo: (typeof TIPOS_POLIESTER)[number]; patron: RegExp }[] = [
  { tipo: 'Amarillo', patron: /AMARILLO/i },
  { tipo: 'Azul', patron: /AZUL/i },
  { tipo: 'Rosado/Gris', patron: /ROSADO|GRIS/i },
  { tipo: 'Naranja', patron: /NARANJA/i },
];

export interface ConsumoOdoo {
  poliester: { mes: string; kg: number[] }[];
  madera: ConsumoMaderaDia[];
}

type Grupo = OdooReadGroupResult & { quantity_product_uom: number; product_id: [number, string] | false };

/** Neto de un mes y producto: a Producción menos lo que vuelve de Producción (excepto lo que Odoo cuenta como producción de bloques). */
async function neto(categ: number, desde: string, porDia: boolean, devolucionesExcluyen?: string): Promise<Map<string, Map<string, number>>> {
  const base: OdooDomain = [
    ['state', '=', 'done'],
    ['date', '>=', desde],
    ['product_id.categ_id', '=', categ],
  ];
  const dev: OdooDomain = [...base, ['location_id.usage', '=', 'production']];
  if (devolucionesExcluyen) dev.push(['location_dest_id.complete_name', 'not ilike', devolucionesExcluyen]);
  const pedir = (domain: OdooDomain) =>
    readGroup({ model: 'stock.move.line', domain, fields: ['quantity_product_uom:sum'], groupBy: [porDia ? 'date:day' : 'date:month', 'product_id'], lazy: false }) as Promise<Grupo[]>;
  const [salidas, vueltas] = await Promise.all([pedir([...base, ['location_dest_id.usage', '=', 'production']]), pedir(dev)]);
  const out = new Map<string, Map<string, number>>();
  const sumar = (gs: Grupo[], signo: number) => {
    for (const g of gs) {
      const mes = g.__range?.[porDia ? 'date:day' : 'date:month']?.from;
      if (!mes || !g.product_id) continue;
      const m = mes.slice(0, porDia ? 10 : 7);
      if (!out.has(m)) out.set(m, new Map());
      const por = out.get(m)!;
      por.set(g.product_id[1], (por.get(g.product_id[1]) ?? 0) + signo * g.quantity_product_uom);
    }
  };
  sumar(salidas, 1);
  sumar(vueltas, -1);
  return out;
}

/** «LISTON 1X3X 2,050» → «1x3 · 2,05 m» (sin ceros de más; las dos formas de escribir el mismo largo cuentan igual). */
export function medidaListon(nombre: string): string {
  const m = nombre.replace(/\s+/g, '').match(/(\d+)X(\d+)X(\d+)[,.](\d+)/i);
  if (!m) return nombre.trim();
  const largo = Number(`${m[3]}.${m[4]}`);
  return `${m[1]}x${m[2]} · ${largo.toFixed(2).replace('.', ',')} m`;
}

/** `desdeMadera`: primer día con pesadas en la hoja de madera (el consumo se pide desde ahí). `pesos`: kg por m² de las placas, de la hoja. */
export async function leerConsumoOdoo(desdeMadera: string, pesos: PesosPlacas): Promise<ConsumoOdoo> {
  // Lo que vuelve a «/Poliester» es producción de bloques, no una devolución; en madera no hay producción: toda vuelta resta.
  const [poli, mad] = await Promise.all([neto(CATEG_POLIESTER, DESDE, false, '/Poliester'), neto(CATEG_MADERA, `${desdeMadera} 03:00:00`, true)]);
  const poliester = [...poli.entries()].map(([mes, prods]) => {
    const kg = TIPOS_POLIESTER.map(() => 0);
    for (const [nombre, v] of prods) {
      const i = TIPO_DE_PRODUCTO.findIndex((t) => t.patron.test(nombre));
      if (i >= 0) kg[i] = kg[i]! + v;
    }
    return { mes, kg };
  });
  const madera = [...mad.entries()].map(([fecha, prods]) => {
    let pie2 = 0;
    let placasKg = 0;
    const listones: Record<string, number> = {};
    for (const [nombre, v] of prods) {
      if (/CHAPADUR/i.test(nombre)) placasKg += v * pesos.chapadur;
      else if (/MDF\s*15/i.test(nombre)) placasKg += v * pesos.mdf15;
      else if (/MDF\s*9/i.test(nombre)) placasKg += v * pesos.mdf9;
      else if (/LIST[OÓ]N/i.test(nombre)) {
        pie2 += v;
        const medida = medidaListon(nombre);
        listones[medida] = (listones[medida] ?? 0) + v;
      }
    }
    return { fecha, pie2, placasKg, listones };
  });
  return { poliester: poliester.sort((a, b) => a.mes.localeCompare(b.mes)), madera: madera.sort((a, b) => a.fecha.localeCompare(b.fecha)) };
}
