import { AREAS } from './areas.config';
import { FICHAS, type Ficha } from '@/data/asistente-fichas';

/** Ficha lista para buscar: las escritas a mano + una "pendiente" por cada tab que todavía no tiene. */
export interface FichaIndexada extends Ficha {
  areaNombre: string;
  tabNombre: string;
  pendiente: boolean;
  /** Texto normalizado donde se busca: nombre del tab, del área y claves. */
  _claves: string[];
  /** Palabras completas del texto de la ficha (la búsqueda por texto es por palabra entera, no por pedazo). */
  _palabras: Set<string>;
}

export const normalizar = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'que', 'es', 'en', 'y', 'o', 'a', 'se', 'por', 'para', 'con', 'como', 'esto', 'este', 'esta', 'sale', 'salen', 'donde', 'dato', 'datos', 'viene', 'vienen', 'sacan', 'saca', 'cual', 'cuales', 'me', 'te', 'lo', 'al', 'mi', 'son', 'hay']);

const ALUSIVAS = new Set(['esto', 'este', 'esta', 'estos', 'estas', 'aca', 'aqui', 'pantalla', 'pestana', 'tab', 'numero', 'numeros', 'dato', 'datos', 'tabla', 'grafico', 'columna', 'indicador']);

let indice: FichaIndexada[] | null = null;

function construir(): FichaIndexada[] {
  const out: FichaIndexada[] = [];
  const escritas = new Map(FICHAS.map((f) => [`${f.area}/${f.tab}`, f]));
  for (const area of AREAS) {
    for (const tab of area.tabs) {
      const f = escritas.get(`${area.slug}/${tab.slug}`);
      const base: Ficha = f ?? { area: area.slug, tab: tab.slug, resumen: '', fuente: '', claves: [] };
      const claves = [tab.name, area.name, ...base.claves].map(normalizar);
      out.push({
        ...base,
        areaNombre: area.name,
        tabNombre: tab.name,
        pendiente: !f,
        _claves: claves,
        _palabras: new Set(normalizar([base.resumen, base.fuente, base.criterio, base.calculo, base.ojo].filter(Boolean).join(' ')).split(' ')),
      });
    }
  }
  return out;
}

export const getIndice = (): FichaIndexada[] => (indice ??= construir());

export interface Resultado {
  ficha: FichaIndexada;
  puntaje: number;
}

/** Puntúa cada ficha: frase de clave completa dentro de la pregunta pesa más que palabras sueltas; la tab donde está parado el usuario suma. */
export function buscar(pregunta: string, rutaActual?: string): Resultado[] {
  const q = normalizar(pregunta);
  const palabras = q.split(' ').filter((p) => p.length > 2 && !STOP.has(p));
  if (!q) return [];
  const [areaActual, tabActual] = (rutaActual ?? '').split('/').filter(Boolean);
  const res: Resultado[] = [];
  const qPad = ` ${q} `; // para buscar claves como palabra/frase entera ("ue" no es parte de "que")
  // "¿De dónde sale esto / este número / acá?": sin nombrar nada, se refiere a la pestaña que tiene abierta.
  const alusivo = q.split(' ').some((w) => ALUSIVAS.has(w));
  for (const f of getIndice()) {
    let p = 0;
    for (const c of f._claves) {
      if (!c) continue;
      if (qPad.includes(` ${c} `)) p += c.includes(' ') ? 6 : 4;
      else if (c.length > 3 && palabras.some((w) => w === c)) p += 3;
    }
    // Coincidencias en el texto de la ficha: palabra entera y, como mucho, 2 puntos. Sirven para desempatar, nunca para decidir solas
    // (antes un "baja" o "sola" suelto sumaba en cualquier ficha y ganaba una pestaña sin relación).
    const claveHit = p > 0;
    let texto = 0;
    for (const w of palabras) if (w.length > 3 && f._palabras.has(w)) texto += 1;
    p += claveHit ? texto : Math.min(texto, 2);
    const esActual = areaActual === f.area && tabActual === f.tab;
    if (esActual) p += alusivo ? 10 : p > 0 ? 3 : 0;
    if (p === 0 && esActual) p = 3; // pregunta suelta estando en una pestaña: lo más probable es que hable de ella
    if (p > 0) res.push({ ficha: f, puntaje: p });
  }
  return res.sort((a, b) => b.puntaje - a.puntaje).slice(0, 3);
}

/** Respuesta de chat corta (la de la ficha, o un resumen recortado si no la tiene). */
export function fichaCorta(f: FichaIndexada): string {
  if (f.pendiente) return `Todavía no tengo cargada la pestaña ${f.areaNombre} › ${f.tabNombre}.`;
  return f.corto ?? `${f.resumen} Sale de: ${f.fuente.split('. ')[0]}.`;
}

/** Ficha completa (botón "Ver detalle" y contexto que se le pasa al modelo). */
export function fichaATexto(f: FichaIndexada): string {
  if (f.pendiente) return `Todavía no tengo cargada la pestaña ${f.areaNombre} › ${f.tabNombre}.`;
  return [
    `${f.areaNombre} › ${f.tabNombre} (/${f.area}/${f.tab})`,
    f.resumen && `Qué muestra: ${f.resumen}`,
    `Fuente: ${f.fuente}`,
    f.criterio && `Criterio: ${f.criterio}`,
    f.calculo && `Cálculo: ${f.calculo}`,
    f.ojo && `Ojo: ${f.ojo}`,
  ]
    .filter(Boolean)
    .join('\n');
}
