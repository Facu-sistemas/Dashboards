import { withTtlCache } from '@/lib/cache';

/**
 * Tasas públicas del BCRA (API de Estadísticas v4, sin credenciales). La v3 quedó deprecada (responde 410).
 * Variable 7 = BADLAR en pesos de bancos privados, TNA en %, un valor por día hábil.
 */
const BCRA_URL = 'https://api.bcra.gob.ar/estadisticas/v4.0/monetarias';
const VARIABLE_BADLAR = 7;

interface RespuestaBcra {
  status: number;
  results?: { idVariable: number; detalle: { fecha: string; valor: number }[] }[];
}

/**
 * BADLAR del mes (promedio de los días hábiles publicados), como fracción (0,232 = 23,2%), por mes yyyy-MM.
 * Es la tasa "del mes", no la del día: así se compara contra la tasa efectiva de venta de valores de ese mes.
 */
export async function getBadlarMensual(desde: string, hasta: string): Promise<Map<string, number>> {
  return withTtlCache(`bcra:badlar:${desde}:${hasta}`, 6 * 60 * 60 * 1000, async () => {
    const res = await fetch(`${BCRA_URL}/${VARIABLE_BADLAR}?desde=${desde}&hasta=${hasta}&limit=3000`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`BCRA respondió ${res.status}`);
    const json = (await res.json()) as RespuestaBcra;
    const detalle = json.results?.[0]?.detalle ?? [];
    const porMes = new Map<string, { suma: number; n: number }>();
    for (const d of detalle) {
      const mes = d.fecha.slice(0, 7);
      const v = porMes.get(mes) ?? { suma: 0, n: 0 };
      v.suma += d.valor;
      v.n += 1;
      porMes.set(mes, v);
    }
    return new Map([...porMes].map(([mes, v]) => [mes, v.suma / v.n / 100]));
  });
}
