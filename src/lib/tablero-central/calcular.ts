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
