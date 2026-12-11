import { INDICADORES } from './catalogo';
import { RESOLVERS } from './resolvers';
import type { ResultadoIndicador } from './resolvers/tipos';

export type ValoresMes = Record<string, ResultadoIndicador>;

/** Calcula en vivo todos los indicadores del mes. Un resolver que falla no tira abajo el resto: ese indicador queda sin dato. */
export async function calcularMes(mes: string): Promise<ValoresMes> {
  const out: ValoresMes = {};
  await Promise.all(
    INDICADORES.map(async (ind) => {
      const fn = ind.resolver ? RESOLVERS[ind.resolver] : undefined;
      if (!fn) {
        out[ind.id] = { valor: null };
        return;
      }
      try {
        out[ind.id] = await fn({ mes });
      } catch (err) {
        console.error(`[tablero-central] ${ind.id}`, err);
        out[ind.id] = { valor: null, detalle: 'No se pudo calcular ahora' };
      }
    }),
  );
  return out;
}

/** Recalcula solo algunos indicadores del mes (para refrescar fotos viejas sin tocar el resto). Los que fallan quedan fuera del resultado. */
export async function calcularIndicadores(mes: string, ids: string[]): Promise<{ valores: ValoresMes; fallidos: string[] }> {
  const valores: ValoresMes = {};
  const fallidos: string[] = [];
  await Promise.all(
    ids.map(async (id) => {
      const ind = INDICADORES.find((i) => i.id === id);
      const fn = ind?.resolver ? RESOLVERS[ind.resolver] : undefined;
      if (!fn) {
        fallidos.push(id);
        return;
      }
      try {
        valores[id] = await fn({ mes });
      } catch (err) {
        console.error(`[tablero-central] ${id}`, err);
        fallidos.push(id);
      }
    }),
  );
  return { valores, fallidos };
}
