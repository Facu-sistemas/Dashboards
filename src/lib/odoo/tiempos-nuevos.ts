import * as XLSX from 'xlsx';
import { withTtlCache } from '@/lib/cache';
import { searchReadAll } from '@/lib/odoo/client';
import { claveTexto } from '@/lib/odoo/rentabilidad/planilla-google';

/**
 * Test > Tiempos nuevos. SOLO LECTURA. Cruza, producto por producto, lo que hoy dice Odoo (tiempo de la lista de materiales
 * `mrp.bom.estimated_time`, en hs, y unidad equivalente `x_studio_equivalente_produccion`) contra la planilla "Matriz de
 * capacidades" de Mejora Continua (pestaña Nuevo_tiempos_capacidades), para ver si el emparejamiento producto -> familia -> grupo
 * es correcto ANTES de hacer el cambio masivo en Odoo. Este módulo no escribe nada en Odoo.
 *
 * Planilla: columnas G (familia de producto), H/I/J (tiempo Grupo 1/2/3, en DÍAS: fracción de día = minutos/1440, por eso hs = días x 24)
 * y K/L/M (unidad equivalente Grupo 1/2/3). Se baja como .xlsx para tener los valores completos (el CSV los redondea).
 */

const PLANILLA_ID = '1VFb0drUf9JKrF_r8zRytPrrxheUH88kCUUTE-Qz3HIQ';
const PESTANA = 'Nuevo_tiempos_capacidades';
const TTL_MS = 5 * 60_000;
/** Diferencia mínima para considerar que dos valores "difieren": 0,005 hs (18 s) en tiempo y 0,005 en unidad equivalente. */
const TOL_HS = 0.005;
const TOL_UE = 0.005;
const ID_CHUNK = 800;

export type Grupo = 1 | 2 | 3;

export interface FamiliaPlanilla {
  nombre: string;
  /** hs por unidad, por grupo (índice 0 = Grupo 1). null = la planilla no tiene valor ("-" o vacío). */
  hs: (number | null)[];
  ue: (number | null)[];
}

export type EstadoFila = 'ok' | 'difiere' | 'sin-match' | 'fuera';

export interface FilaTiempos {
  id: number;
  codigo: string;
  nombre: string;
  categoria: string;
  /** Familia de la planilla a la que se emparejó el producto (null si no se pudo). */
  familia: string | null;
  grupo: Grupo | null;
  /** Por qué se emparejó así o por qué no se pudo. */
  regla: string;
  /** Tiempo de la lista de materiales en Odoo (hs). null = el producto no tiene lista. */
  odooHs: number | null;
  /** Hay más de una lista de materiales con tiempos distintos: se muestra la primera. */
  listasDistintas: boolean;
  odooUe: number | null;
  planillaHs: number | null;
  planillaUe: number | null;
  difHs: boolean;
  difUe: boolean;
  estado: EstadoFila;
}

export interface TiemposNuevosResultado {
  generado: string;
  filas: FilaTiempos[];
  categorias: string[];
  familias: FamiliaPlanilla[];
  resumen: {
    productos: number;
    colchones: number;
    coinciden: number;
    difieren: number;
    sinMatch: number;
    fuera: number;
    difierenHs: number;
    difierenUe: number;
  };
}

// ---------------------------------------------------------------- planilla

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Familias de la pestaña (filas con nombre en G y al menos un valor numérico en H:M), en el orden de la planilla. */
export async function leerFamiliasPlanilla(): Promise<FamiliaPlanilla[]> {
  return withTtlCache('tiempos-nuevos:planilla', TTL_MS, async () => {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${PLANILLA_ID}/export?format=xlsx`);
    if (!res.ok) throw new Error(`No se pudo leer la planilla (Google respondió ${res.status}). ¿Sigue compartida con "cualquiera con el enlace"?`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('Google no devolvió la planilla: revisá que siga compartida con "cualquiera con el enlace".');
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[PESTANA];
    if (!ws) throw new Error(`La planilla ya no tiene la pestaña "${PESTANA}".`);
    const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
    const ini = filas.findIndex((f) => typeof f[6] === 'string' && claveTexto(f[6]) === 'FAMILIA DE PRODUCTO');
    if (ini < 0) throw new Error('No encontré el encabezado "FAMILIA DE PRODUCTO" en la planilla: ¿cambió la estructura?');
    const out: FamiliaPlanilla[] = [];
    for (let i = ini + 1; i < filas.length; i++) {
      const f = filas[i]!;
      const nombre = typeof f[6] === 'string' ? f[6].trim() : '';
      if (!nombre) break; // la lista de familias termina en la primera fila en blanco; debajo vienen las notas de reglas
      const hsDias = [num(f[7]), num(f[8]), num(f[9])];
      const ue = [num(f[10]), num(f[11]), num(f[12])];
      if (![...hsDias, ...ue].some((x) => x !== null)) break;
      out.push({ nombre, hs: hsDias.map((d) => (d === null ? null : d * 24)), ue });
    }
    if (out.length === 0) throw new Error('La pestaña de la planilla no trae familias de producto.');
    return out;
  });
}

// ---------------------------------------------------------------- reglas de emparejamiento

/** Reglas escritas al pie de la planilla (celdas G28:G32): qué modelos pertenecen a cada familia. */
const MODELOS_POR_FAMILIA: { familia: string; modelos: string[] }[] = [
  { familia: 'ESPUMA EURO + MANIJA + AIREADOR', modelos: ['ZAFIRO', 'ESMERALDA', 'ELIOS'] },
  // GEMA: Mejora Continua (15/12/2026) la corrigió a Soft + Euro + Manija + Aireador (fila "SOFT+EURO+MANIJA+ AIREADOR" de la planilla).
  { familia: 'ESPUMA SOFT EURO + MANIJA + AIREADOR', modelos: ['GEMA'] },
  { familia: 'EPS EURO', modelos: ['MAGNUM'] },
  { familia: 'ESPUMA SOFT EURO', modelos: ['COMFY', 'PURITY'] },
  { familia: 'ESPUMA SOFT EURO + REMALLADO', modelos: ['HARMONY', 'SOFTY', 'SERENITY'] },
];
/** Modelos con remallado (nota "REMALLADO" de la planilla) que no figuran arriba: la familia depende de si es Euro o simple. */
const MODELOS_REMALLADO = ['SENSE', 'SELECT'];

/** Modelo del producto: el nombre sin prefijo (ESP/ESPUMA/EPS/POCKET/RES/RESORTE), sin medida y sin la marca después del guion. */
export function modeloDe(nombre: string): string {
  let s = nombre.toUpperCase();
  s = s.replace(/\d{2,3}\s*X\s*\d{2,3}.*$/, '').trim();
  s = s.replace(/^(ESPUMA|ESP|EPS|POCKET|RESORTE|RES)\s+/, '');
  return s.split('-')[0]!.trim();
}

/** Grupo por ancho: hasta 120 cm Grupo 1; 130 a 150 Grupo 2; 160 o más Grupo 3 (misma regla que usa Finanzas para los colchones). En bicónico, de 130 para arriba es Grupo 2. */
export function grupoDe(nombre: string, familia?: string | null): Grupo | null {
  const m = /(\d{2,3})\s*X\s*(\d{2,3})/.exec(nombre.toUpperCase());
  if (!m) return null;
  const ancho = Number(m[1]);
  // Resorte bicónico: la planilla (hoja Complemento de Tiempos, "RESORTE BICÓNICO 130 A 200") junta todo lo de 130 para arriba; Maia confirmó que el de 160 es Grupo 2.
  if (familia?.startsWith('RESORTE BICONICO')) return ancho <= 120 ? 1 : 2;
  return ancho <= 120 ? 1 : ancho <= 150 ? 2 : 3;
}

interface Emparejado {
  familia: string | null;
  regla: string;
}

/** Familia de la planilla que le corresponde a un colchón de Odoo, o null con el motivo si no hay regla. */
export function familiaDe(categoria: string, nombre: string): Emparejado {
  const n = nombre.toUpperCase();
  const modelo = modeloDe(nombre);
  const euro = /EURO\s?P\b/.test(n);
  const noVol = /NO\s?VOL/.test(n);
  const porNombre = MODELOS_POR_FAMILIA.find((r) => r.modelos.includes(modelo));

  if (/FUNDA HOTELERA/.test(n)) return { familia: 'FUNDA HOTELERA', regla: 'Nombre "Funda hotelera".' };
  if (categoria === 'Colchones / Bases') {
    return /OLIMPO/.test(n)
      ? { familia: 'BASE OLIMPO', regla: 'Base Olimpo.' }
      : { familia: 'BASE COLOR', regla: 'Cualquier otra base (colores y Milenium) va como Base color.' };
  }
  if (categoria === 'Colchones / Eps') {
    if (porNombre) return { familia: porNombre.familia, regla: `Planilla: ${modelo} es ${porNombre.familia}.` };
    return noVol ? { familia: 'EPS NOVOL', regla: 'Nombre "No vol".' } : { familia: null, regla: `Sin regla: modelo EPS "${modelo}" no figura en la planilla.` };
  }
  if (categoria === 'Colchones / Espuma') {
    if (/CUNA/.test(n)) return { familia: 'CUNA', regla: 'Nombre "Cuna".' };
    if (porNombre) return { familia: porNombre.familia, regla: `Planilla: ${modelo} es ${porNombre.familia}.` };
    if (MODELOS_REMALLADO.includes(modelo)) {
      return euro
        ? { familia: 'ESPUMA EURO + REMALLADO', regla: `Planilla: ${modelo} lleva remallado; con "Euro P" es Espuma Euro + Remallado.` }
        : { familia: 'ESPUMA SIMPLE + REMALLADO', regla: `Planilla: ${modelo} lleva remallado; sin "Euro P" es Espuma Simple + Remallado.` };
    }
    if (noVol) return { familia: 'ESPUMA NO VOL', regla: 'Nombre "No vol".' };
    return euro ? { familia: 'ESPUMA EURO', regla: 'Nombre con "Euro P" (sin accesorios en la planilla).' } : { familia: 'ESPUMA SIMPLE', regla: 'Sin "Euro P" ni accesorios: espuma simple.' };
  }
  if (categoria === 'Colchones / Resorte') {
    if (!/^POCKET\b/.test(n)) {
      return { familia: 'RESORTE BICONICO EURO', regla: 'Confirmado por Mejora Continua: un resorte sin la palabra Pocket es Bicónico Euro.' };
    }
    if (noVol) return { familia: 'RESORTE POCKET NOVOL + AIREADOR', regla: 'Pocket con "No vol".' };
    if (euro && MODELOS_REMALLADO.includes(modelo)) return { familia: 'RESORTE POCKET EURO + AIREADOR + REMALLADO', regla: `Pocket Euro de ${modelo} (lleva remallado).` };
    if (euro) return { familia: 'RESORTE POCKET EURO + AIREADOR', regla: 'Pocket con "Euro P": Pocket Euro + Aireador.' };
    return { familia: null, regla: 'Sin regla: Pocket sin "Euro P" ni "No vol" no figura en la planilla.' };
  }
  return { familia: null, regla: 'Categoría que la planilla no contempla.' };
}

// ---------------------------------------------------------------- Odoo

type BomRow = {
  id: number;
  product_tmpl_id: [number, string];
  product_id: [number, string] | false;
  estimated_time: number;
};
type TemplateRow = {
  id: number;
  name: string;
  default_code: string | false;
  categ_id: [number, string] | false;
  x_studio_equivalente_produccion: number;
};

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const esColchon = (categoria: string): boolean => categoria.startsWith('Colchones /');

export async function getTiemposNuevos(): Promise<TiemposNuevosResultado> {
  const [familias, boms] = await Promise.all([
    leerFamiliasPlanilla(),
    searchReadAll<BomRow>({
      model: 'mrp.bom',
      domain: [['active', '=', true]],
      fields: ['product_tmpl_id', 'product_id', 'estimated_time'],
    }),
  ]);

  const bomsPorTemplate = new Map<number, number[]>();
  for (const b of boms) {
    const arr = bomsPorTemplate.get(b.product_tmpl_id[0]) ?? [];
    arr.push(b.estimated_time);
    bomsPorTemplate.set(b.product_tmpl_id[0], arr);
  }

  const templates: TemplateRow[] = [];
  for (const ids of chunks([...bomsPorTemplate.keys()], ID_CHUNK)) {
    templates.push(
      ...(await searchReadAll<TemplateRow>({
        model: 'product.template',
        domain: [['id', 'in', ids]],
        fields: ['name', 'default_code', 'categ_id', 'x_studio_equivalente_produccion'],
      })),
    );
  }

  const porClave = new Map(familias.map((f) => [claveTexto(f.nombre), f]));
  const filas: FilaTiempos[] = [];

  for (const t of templates) {
    const categoria = t.categ_id ? t.categ_id[1] : '';
    // Los intermedios (PI) no son productos terminados: la planilla no los contempla ni se cargan por acá.
    if (categoria === 'PI' || categoria.startsWith('PI /')) continue;
    const tiempos = bomsPorTemplate.get(t.id) ?? [];
    const odooHs = tiempos.length > 0 ? tiempos[0]! : null;
    const listasDistintas = tiempos.some((x) => Math.abs(x - tiempos[0]!) > 1e-9);
    const odooUe = t.x_studio_equivalente_produccion || 0;
    const base = { id: t.id, codigo: t.default_code || '', nombre: t.name, categoria, odooHs, listasDistintas, odooUe };

    if (!esColchon(categoria)) {
      filas.push({ ...base, familia: null, grupo: null, regla: 'La planilla solo cubre colchones.', planillaHs: null, planillaUe: null, difHs: false, difUe: false, estado: 'fuera' });
      continue;
    }

    const emp = familiaDe(categoria, t.name);
    const grupo = grupoDe(t.name, emp.familia);
    // La planilla escribe a veces la familia sin "ESPUMA" adelante (p. ej. "SOFT+EURO+MANIJA+ AIREADOR"): se prueba también así.
    const clave = emp.familia ? claveTexto(emp.familia) : '';
    const fam = emp.familia ? (porClave.get(clave) ?? porClave.get(clave.replace(/^ESPUMA /, ''))) : undefined;
    let regla = emp.regla;
    let planillaHs: number | null = null;
    let planillaUe: number | null = null;
    if (emp.familia && !fam) regla = `La planilla no tiene la familia "${emp.familia}".`;
    else if (fam && grupo === null) regla = `${regla} No pude leer la medida del nombre.`;
    else if (fam && grupo !== null) {
      planillaHs = fam.hs[grupo - 1] ?? null;
      planillaUe = fam.ue[grupo - 1] ?? null;
      if (planillaHs === null && planillaUe === null) regla = `${regla} La planilla no tiene valores de ${fam.nombre} para el Grupo ${grupo}.`;
    }

    if (planillaHs === null && planillaUe === null) {
      filas.push({ ...base, familia: fam ? fam.nombre : emp.familia, grupo, regla, planillaHs, planillaUe, difHs: false, difUe: false, estado: 'sin-match' });
      continue;
    }
    const difHs = planillaHs !== null && (odooHs === null || Math.abs(odooHs - planillaHs) > TOL_HS);
    const difUe = planillaUe !== null && Math.abs(odooUe - planillaUe) > TOL_UE;
    filas.push({ ...base, familia: fam!.nombre, grupo, regla, planillaHs, planillaUe, difHs, difUe, estado: difHs || difUe ? 'difiere' : 'ok' });
  }

  filas.sort((a, b) => a.categoria.localeCompare(b.categoria, 'es') || a.nombre.localeCompare(b.nombre, 'es'));
  const col = filas.filter((f) => f.estado !== 'fuera');
  return {
    generado: new Date().toISOString(),
    filas,
    categorias: [...new Set(filas.map((f) => f.categoria))].sort((a, b) => a.localeCompare(b, 'es')),
    familias,
    resumen: {
      productos: filas.length,
      colchones: col.length,
      coinciden: filas.filter((f) => f.estado === 'ok').length,
      difieren: filas.filter((f) => f.estado === 'difiere').length,
      sinMatch: filas.filter((f) => f.estado === 'sin-match').length,
      fuera: filas.filter((f) => f.estado === 'fuera').length,
      difierenHs: filas.filter((f) => f.difHs).length,
      difierenUe: filas.filter((f) => f.difUe).length,
    },
  };
}
