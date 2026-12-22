import * as XLSX from 'xlsx';
import { withTtlCache } from '@/lib/cache';
import { searchReadAll } from '@/lib/odoo/client';
import type { OdooDomain } from '@/lib/odoo/types';

/**
 * Test > Tiempos nuevos > Sillones. SOLO LECTURA. Cruza el tiempo de la lista de materiales de cada PRODUCTO INTERMEDIO de sillón
 * (PIP1, PIP2, PIC2, PIC1, TAP y ALL) contra la planilla de tiempos de sillones.
 *
 * Planilla: `TOTAL_por_producto` trae, por sillón, los minutos por unidad de cada producto intermedio (SIN el suplemento del
 * 16,7 %). `Resumen_por_producto` dice qué nombre de Odoo (columna A) corresponde a cada fila de TOTAL (columna B) y si esa
 * equivalencia es segura o "SUPUESTA" (columna C).
 *
 * El intermedio de cada etapa NO se arma por el nombre: se recorre la lista de materiales real del sillón en Odoo (así los SUMA
 * llegan a sus "EST SUMA - …" y los MAREA a los nombres sin "(n MOD)"). Si la lista no lo trae, se prueba "<ETAPA> <sillón>".
 */

const PLANILLA_ID = '19wlcM5NbpIuXqnwLqDtlFcYjli7lhonU3nESOt9wj0g';
const TTL_MS = 5 * 60_000;
/**
 * Nombres de la planilla que en Odoo se escriben distinto (comas, guiones, abreviaturas). Los armé comparando nombres, así que las
 * filas quedan marcadas como "revisar". Los que no son evidentes (Stella Relax, Palermo Rinc Conj-3, etc.) no están: van a consultar.
 */
const ALIAS: Record<string, string> = {
  'MUNICH, SOFA-1/3CPOS(STD)': 'MUNICH SOFA 1/3 CPO (STD)',
  'ONIX CONJ 3 STD (5MOD)': 'ONIX CONJ 3 (5 MOD)',
  'SIMON, SOFA-1CPO(STD)': 'SIMON SOFA 1 CPO (STD)',
  'SIMON, SOFA-2CPO(+60)': 'SIMON SOFA 2 CPO (+60)',
  'SOHO': 'SOHO SOFA CAMA 1/3',
  'TULIO, S1C(STD)': 'TULIO SOFA 1 CPO',
  'TULIO, S2C(+60)': 'TULIO SOFA 2 CPO (+60)',
  'URBAN, SOFA-1/2CPOS(-29)': 'URBAN SOFA 1/2 CPO (-29)',
  'URBAN, SOFA-1/3CPOS(STD)': 'URBAN SOFA 1/3 CPO (STD)',
  'URBAN- RINCONERO': 'URBAN RINCONERO',
  'NINA 1CP': 'NINA SOFA 1 CPO',
};

/** Filas de la planilla que en Odoo son más de un sillón, con los mismos tiempos para todos. */
const VARIOS: Record<string, string[]> = {
  'BASE MARINERA': ['MARINERA SAHARA BEIGE', 'MARINERA SAHARA GRIS'],
};

/** 0,005 hs = 18 segundos. */
const TOL_HS = 0.005;

/** Etapa -> columna (índice 0) de TOTAL_por_producto. TAP sale de "TAP TOTAL" (línea + costura). */
export const ETAPAS = [
  { etapa: 'PIP1', col: 1 },
  { etapa: 'PIP2', col: 2 },
  { etapa: 'PIC2', col: 4 },
  { etapa: 'PIC1', col: 5 },
  { etapa: 'TAP', col: 10 },
  { etapa: 'ALL', col: 8 },
] as const;
export type Etapa = (typeof ETAPAS)[number]['etapa'];

export type EstadoSillon = 'ok' | 'difiere' | 'sin-match';

export interface FilaSillon {
  clave: string;
  /** Nombre del sillón en Odoo (Resumen_por_producto, columna A). */
  sillon: string;
  /** Fila de TOTAL_por_producto de donde salen los minutos. */
  hoja: string;
  /** La planilla marca la equivalencia de nombres como supuesta: revisarla. */
  supuesta: boolean;
  etapa: Etapa;
  /** Producto intermedio real de Odoo; si no se encontró, "<ETAPA> <sillón>" (ese nombre no existe). */
  producto: string;
  /** Cómo se encontró, u otras cosas a revisar (varios intermedios, intermedio compartido). */
  nota: string;
  /** Minutos por unidad según la planilla, sin suplemento. */
  planillaMin: number;
  /** Tiempo de la lista de materiales en Odoo (hs). null = no existe el producto intermedio con lista. */
  odooHs: number | null;
  listasDistintas: boolean;
  /** Columna "Falta dato de" de la planilla: el total de ese sillón está incompleto. */
  faltaDato: string;
}

export interface SillonesResultado {
  generado: string;
  filas: FilaSillon[];
  tolHs: number;
  modelosPlanilla: number;
  sillones: number;
}

type FilaHoja = unknown[];
type Planilla = { total: Map<string, FilaHoja>; resumen: FilaHoja[] };

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const normalizar = (s: string): string => s.trim().toUpperCase().replace(/\s+/g, ' ');

async function leerPlanilla(): Promise<Planilla> {
  return withTtlCache('tiempos-nuevos:sillones', TTL_MS, async () => {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${PLANILLA_ID}/export?format=xlsx`);
    if (!res.ok) throw new Error(`No se pudo leer la planilla de sillones (Google respondió ${res.status}). ¿Sigue compartida con "cualquiera con el enlace"?`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('Google no devolvió la planilla de sillones: revisá que siga compartida con "cualquiera con el enlace".');
    const wb = XLSX.read(buf, { type: 'array' });
    const hoja = (nombre: string): FilaHoja[] => {
      const ws = wb.Sheets[nombre];
      if (!ws) throw new Error(`La planilla de sillones ya no tiene la pestaña "${nombre}".`);
      return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
    };
    const total = hoja('TOTAL_por_producto');
    const cabecera = total[0] ?? [];
    // Si cambian el orden de las columnas, mejor cortar que cruzar tiempos equivocados.
    const esperado: [number, string][] = [[1, 'PIP1'], [2, 'PIP2'], [3, 'CORTE DE TELA'], [4, 'PIC2'], [5, 'PIC1'], [8, 'ALL'], [10, 'TAP']];
    for (const [i, nombre] of esperado) {
      if (!normalizar(texto(cabecera[i])).startsWith(nombre)) throw new Error(`Cambió la estructura de TOTAL_por_producto: en la columna ${i + 1} esperaba "${nombre}".`);
    }
    return {
      total: new Map(total.slice(1).filter((f) => texto(f[0])).map((f) => [normalizar(texto(f[0])), f])),
      resumen: hoja('Resumen_por_producto').slice(1).filter((f) => texto(f[0])),
    };
  });
}

type BomRow = { id: number; product_tmpl_id: [number, string]; estimated_time: number; bom_line_ids: number[] };
type TemplateRow = { id: number; name: string; categ_id: [number, string] | false };
type LineRow = { id: number; bom_id: [number, string]; child_bom_id: [number, string] | false };

const CAMPOS_BOM = ['product_tmpl_id', 'estimated_time', 'bom_line_ids'];
const LOTE = 800;

async function enLotes<T extends Record<string, unknown>>(model: string, ids: number[], campo: string, fields: string[], extra: OdooDomain = []): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += LOTE) {
    out.push(...(await searchReadAll<T>({ model, domain: [...extra, [campo, 'in', ids.slice(i, i + LOTE)]], fields })));
  }
  return out;
}

export async function getTiemposSillones(): Promise<SillonesResultado> {
  const [planilla, templates] = await Promise.all([
    leerPlanilla(),
    searchReadAll<TemplateRow>({
      model: 'product.template',
      domain: ['|', ['categ_id.complete_name', '=', 'PI'], ['categ_id.complete_name', 'ilike', 'Sillon']],
      fields: ['name', 'categ_id'],
    }),
  ]);
  const esPi = (t: TemplateRow) => !!t.categ_id && t.categ_id[1] === 'PI';
  const nombreDe = new Map(templates.map((t) => [t.id, t.name]));
  const piPorNombre = new Map(templates.filter(esPi).map((t) => [normalizar(t.name), t.id]));
  const sillonesOdoo = templates.filter((t) => !esPi(t));

  const filasPlanilla = planilla.resumen.flatMap((r) => {
    const hoja = texto(r[1]);
    const t = planilla.total.get(normalizar(hoja));
    if (!t) return [];
    const supuesta = texto(r[2]).toUpperCase().startsWith('SUPUESTA');
    return (VARIOS[texto(r[0])] ?? [texto(r[0])]).map((sillon) => ({ sillon, hoja, supuesta, t }));
  });
  // Sillones agregados en TOTAL pero todavía no en Resumen: entran si se llaman igual que en Odoo.
  const enResumen = new Set(planilla.resumen.map((r) => normalizar(texto(r[1]))));
  const nombresOdoo = new Set(sillonesOdoo.map((s) => normalizar(s.name)));
  for (const [clave, t] of planilla.total) {
    if (enResumen.has(clave) || !nombresOdoo.has(clave)) continue;
    filasPlanilla.push({ sillon: texto(t[0]), hoja: texto(t[0]), supuesta: false, t });
  }

  // Por sillón, el producto terminado base (nombre exacto) y, por si el base no tiene lista, la primera variante con tela.
  const raices = new Map<string, number[]>();
  for (const { sillon } of filasPlanilla) {
    const buscado = normalizar(ALIAS[sillon] ?? sillon);
    const exacto = sillonesOdoo.find((t) => normalizar(t.name) === buscado);
    const variante = sillonesOdoo.find((t) => normalizar(t.name).startsWith(`${buscado} - `));
    raices.set(sillon, [exacto?.id, variante?.id].filter((x): x is number => x !== undefined));
  }

  // Bajada por niveles de las listas de materiales: sillón -> TAP -> PIC/PIP/CTEL…
  const bomPorId = new Map<number, BomRow>();
  const hijos = new Map<number, number[]>();
  let nivel = await enLotes<BomRow>('mrp.bom', [...new Set([...raices.values()].flat())], 'product_tmpl_id', CAMPOS_BOM, [['active', '=', true]]);
  const bomsDeRaiz = new Map<number, number[]>();
  for (const b of nivel) bomsDeRaiz.set(b.product_tmpl_id[0], [...(bomsDeRaiz.get(b.product_tmpl_id[0]) ?? []), b.id]);
  for (let n = 0; n < 5 && nivel.length > 0; n++) {
    for (const b of nivel) bomPorId.set(b.id, b);
    const lineas = await enLotes<LineRow>('mrp.bom.line', nivel.flatMap((b) => b.bom_line_ids), 'id', ['bom_id', 'child_bom_id']);
    const nuevos = new Set<number>();
    for (const l of lineas) {
      if (!l.child_bom_id) continue;
      hijos.set(l.bom_id[0], [...(hijos.get(l.bom_id[0]) ?? []), l.child_bom_id[0]]);
      if (!bomPorId.has(l.child_bom_id[0])) nuevos.add(l.child_bom_id[0]);
    }
    nivel = await enLotes<BomRow>('mrp.bom', [...nuevos], 'id', CAMPOS_BOM);
  }

  // Tiempos de todas las listas activas de los intermedios (para detectar listas con valores distintos).
  const listasPi = await enLotes<BomRow>('mrp.bom', [...piPorNombre.values()], 'product_tmpl_id', CAMPOS_BOM, [['active', '=', true]]);
  const tiempos = new Map<number, number[]>();
  for (const b of listasPi) tiempos.set(b.product_tmpl_id[0], [...(tiempos.get(b.product_tmpl_id[0]) ?? []), b.estimated_time]);

  const arbolDe = (sillon: string): number[] => {
    const vistos = new Set<number>();
    const pila = (raices.get(sillon) ?? []).flatMap((t) => bomsDeRaiz.get(t) ?? []);
    const encontrados = new Set<number>();
    while (pila.length > 0) {
      const id = pila.pop()!;
      if (vistos.has(id)) continue;
      vistos.add(id);
      for (const h of hijos.get(id) ?? []) {
        const tmpl = bomPorId.get(h)?.product_tmpl_id[0];
        if (tmpl !== undefined) encontrados.add(tmpl);
        pila.push(h);
      }
    }
    return [...encontrados];
  };

  const filas: FilaSillon[] = [];
  const sillones = new Set<string>();
  for (const { sillon, hoja, supuesta, t } of filasPlanilla) {
    sillones.add(sillon);
    const arbol = arbolDe(sillon);
    for (const { etapa, col } of ETAPAS) {
      const min = t[col];
      if (typeof min !== 'number' || min <= 0) continue; // vacío o 0: el sillón no lleva esa pieza (o la planilla no tiene el dato)
      const armado = `${etapa} ${sillon}`;
      const candidatos = arbol.filter((id) => normalizar(nombreDe.get(id) ?? '').startsWith(`${etapa} `));
      // ALL solo si está en la lista de materiales del sillón: no se busca por nombre ni se muestra como faltante.
      if (etapa === 'ALL' && candidatos.length === 0) continue;
      const elegido =
        candidatos.find((id) => normalizar(nombreDe.get(id)!) === normalizar(armado)) ??
        candidatos.find((id) => normalizar(nombreDe.get(id)!).startsWith(`${etapa} EST `)) ??
        candidatos.sort((a, b) => nombreDe.get(a)!.localeCompare(nombreDe.get(b)!, 'es'))[0] ??
        piPorNombre.get(normalizar(armado));
      const lista = elegido === undefined ? [] : (tiempos.get(elegido) ?? []);
      const producto = elegido === undefined ? armado : nombreDe.get(elegido)!;
      const notas: string[] = [];
      if (elegido !== undefined && normalizar(producto) !== normalizar(armado)) notas.push('tomado de la lista de materiales del sillón');
      if (ALIAS[sillon]) notas.push(`en Odoo se llama ${ALIAS[sillon]}`);
      if (candidatos.length > 1) notas.push(`la lista tiene ${candidatos.length} ${etapa}: ${candidatos.map((id) => nombreDe.get(id)).join(' / ')}`);
      filas.push({
        clave: armado,
        sillon,
        hoja,
        supuesta: supuesta || sillon in ALIAS,
        etapa,
        producto,
        nota: notas.join('. '),
        planillaMin: min,
        odooHs: lista.length > 0 ? lista[0]! : null,
        listasDistintas: lista.some((x) => Math.abs(x - lista[0]!) > 1e-9),
        faltaDato: texto(t[11]),
      });
    }
  }

  // Un mismo intermedio usado por sillones con tiempos distintos no se puede cargar sin decidir cuál vale.
  const porProducto = new Map<string, FilaSillon[]>();
  for (const f of filas) if (f.odooHs !== null) porProducto.set(f.producto, [...(porProducto.get(f.producto) ?? []), f]);
  for (const grupo of porProducto.values()) {
    if (grupo.length < 2 || grupo.every((f) => Math.abs(f.planillaMin - grupo[0]!.planillaMin) < 0.01)) continue;
    for (const f of grupo) {
      f.nota = [f.nota, `OJO: intermedio compartido con ${grupo.filter((o) => o !== f).map((o) => o.sillon).join(', ')}, con otro tiempo`].filter(Boolean).join('. ');
    }
  }

  filas.sort((a, b) => a.sillon.localeCompare(b.sillon, 'es'));
  return { generado: new Date().toISOString(), filas, tolHs: TOL_HS, modelosPlanilla: planilla.total.size, sillones: sillones.size };
}
