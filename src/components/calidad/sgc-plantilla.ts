import { SGC_EJEMPLO } from './sgc-ejemplo';
import type { ItemCheck, MatrizSgc, SgcDatos } from './sgc-types';

/**
 * true = las secciones que nunca se guardaron en Supabase arrancan con los datos de la planilla
 * de Google Sheets (y SgcApp las graba en la base la primera vez que se abre el tab).
 * false = arrancan en blanco (áreas, pasos y procedimientos de la planilla, sin estados).
 */
export const SGC_USAR_EJEMPLO = true;

const matrizVacia = (m: MatrizSgc): MatrizSgc => ({
  areas: m.areas.map((a) => ({ ...a, estados: {} })),
  historial: {},
});
const checksVacios = (items: ItemCheck[]): ItemCheck[] => items.map((i) => ({ ...i, estado: null, nota: '' }));

export const SGC_VACIO: SgcDatos = {
  general: matrizVacia(SGC_EJEMPLO.general),
  colchones: matrizVacia(SGC_EJEMPLO.colchones),
  hallazgos: [],
  acciones: [],
  recall: checksVacios(SGC_EJEMPLO.recall),
  procedimientos: checksVacios(SGC_EJEMPLO.procedimientos),
};

export const SGC_PLANTILLA: SgcDatos = SGC_USAR_EJEMPLO ? SGC_EJEMPLO : SGC_VACIO;
