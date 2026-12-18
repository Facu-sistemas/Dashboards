import type { APIRoute } from 'astro';
import { z } from 'zod';
import { listarEspumadoDias } from '@/lib/supabase/espumado-dia';
import { calcularFilas } from '@/lib/espumado-stock';
import { BLOQUES_CATALOGO, bloqueKey, stockIdeal } from '@/lib/espumado-catalogo';
import type { ConsumoFila } from '@/lib/espumado-plan';
import { handleApiRoute, ApiValidationError } from '@/lib/api-helpers';

export const prerender = false;

function hoyLocal(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}

function sumarDia(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const diasSchema = z.coerce.number().int().min(7).max(365);

// GET /api/espumado-analisis?dias=90 — qué bloques se consumen más (por tipo y medida) con lo cargado en la web.
export const GET: APIRoute = async ({ url }) => {
  return handleApiRoute(async () => {
    const parsed = diasSchema.safeParse(url.searchParams.get('dias') ?? '90');
    if (!parsed.success) throw new ApiValidationError('Días inválidos (entre 7 y 365)');
    const dias = parsed.data;
    const hoy = hoyLocal();
    const desde = sumarDia(hoy, -(dias - 1));

    const { disponible, filas } = await listarEspumadoDias(hoy);
    const stock = new Map(calcularFilas(filas, hoy).map((f) => [bloqueKey(f.tipo, f.medida), f.final]));
    const enPeriodo = filas.filter((r) => r.fecha >= desde);
    const primerDia = enPeriodo.reduce<string | null>((m, r) => (m === null || r.fecha < m ? r.fecha : m), null);

    const out: ConsumoFila[] = BLOQUES_CATALOGO.map((b) => {
      const propias = enPeriodo.filter((r) => r.tipo === b.tipo && r.medida === b.medida);
      const consumo = propias.reduce((a, r) => a + r.colchones + r.living, 0);
      const key = bloqueKey(b.tipo, b.medida);
      return {
        tipo: b.tipo,
        medida: b.medida,
        consumo,
        kg: Math.round(consumo * b.kgUnidad),
        diasConConsumo: propias.filter((r) => r.colchones + r.living > 0).length,
        porDia: consumo / dias,
        stock: stock.get(key) ?? 0,
        ideal: stockIdeal(b.tipo, b.medida),
      };
    });
    return { dias, desde, primerDia, disponible, filas: out };
  });
};
