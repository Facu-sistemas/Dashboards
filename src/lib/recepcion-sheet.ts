import { withTtlCache } from '@/lib/cache';
import { ENCABEZADOS, PREFIJO_LOTE, armarFila, type Recepcion, type RecepcionGuardada, type RecepcionMaestros } from '@/lib/recepcion-mp';

/**
 * Puente (solo servidor) con la hoja «CONTROL DE RECEPCION»: un Apps Script propio (docs/recepcion-mp/puente.gs) publicado como app web
 * lee las listas y agrega la fila en INGRESOS. La clave viaja en el cuerpo, nunca en la URL ni al navegador.
 */

export class RecepcionSheetError extends Error {}

const config = () => {
  const { RECEPCION_SCRIPT_URL: url, RECEPCION_SCRIPT_CLAVE: clave } = import.meta.env;
  return url && clave ? { url, clave } : null;
};

async function llamar<T>(accion: 'maestros' | 'guardar', datos: Record<string, unknown> = {}): Promise<T> {
  const c = config();
  if (!c) throw new RecepcionSheetError('Falta conectar la hoja de Google (RECEPCION_SCRIPT_URL y RECEPCION_SCRIPT_CLAVE).');
  const dudoso = accion === 'guardar' ? ' No se sabe si llegó a guardarse: volvé a apretar Guardar sin cambiar nada (no se duplica).' : '';
  let cuerpo: { ok?: boolean; error?: string; data?: T };
  try {
    const res = await fetch(c.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clave: c.clave, accion, ...datos }),
      signal: AbortSignal.timeout(45_000),
    });
    cuerpo = await res.json();
  } catch (e) {
    console.error('[recepcion-mp]', accion, e instanceof Error ? e.message : e);
    throw new RecepcionSheetError(`La hoja de Google no respondió.${dudoso}`);
  }
  if (!cuerpo.ok || cuerpo.data === undefined) throw new RecepcionSheetError(cuerpo.error ?? `Respuesta inesperada de la hoja.${dudoso}`);
  return cuerpo.data;
}

export async function leerMaestros(): Promise<RecepcionMaestros> {
  if (!config()) return { configurado: false, proveedores: [], productos: [], responsables: [], hojaUrl: '' };
  const m = await withTtlCache('recepcion-mp-maestros', 5 * 60_000, () => llamar<Omit<RecepcionMaestros, 'configurado'>>('maestros'));
  return { configurado: true, ...m };
}

export async function guardarRecepcion(r: Recepcion): Promise<RecepcionGuardada> {
  const { fila } = await llamar<{ fila: number }>('guardar', { id: r.id, encabezados: ENCABEZADOS, fila: armarFila(r) });
  return { fila, lote: PREFIJO_LOTE + r.lote };
}
