import type { APIRoute } from 'astro';
import { leerCorteSheet, CORTE_SHEET_URL } from '@/lib/espumado-corte-sheet';
import { bloqueKey } from '@/lib/espumado-catalogo';
import { handleApiRoute } from '@/lib/api-helpers';
import type { MaiCorteDia } from '@/lib/espumado-mai';

export const prerender = false;

function hoyLocal(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}

export interface MaiVivo {
  hoy: string;
  corte: {
    origen: 'hoja' | 'embebido';
    error: string | null;
    url: string;
    /** Día (AAAA-MM-DD) → bloques por «tipo|medida». Solo los días que figuran en la hoja. */
    dias: Record<string, MaiCorteDia>;
  };
}

// GET /api/espumado-mai-vivo — lo que se lee en vivo para la pestaña «Espumado (Mai)»: el corte de poliéster de la hoja de Google.
export const GET: APIRoute = async () => {
  return handleApiRoute(async () => {
    const hoy = hoyLocal();

    const corte = await leerCorteSheet(hoy).then(
      (r) => {
        const dias: Record<string, MaiCorteDia> = {};
        for (const f of r.fechas) dias[f] = { s: {}, no: [], avisos: [] };
        for (const l of r.lineas) {
          const d = (dias[l.fecha] ??= { s: {}, no: [], avisos: [] });
          const k = bloqueKey(l.tipo, l.medida);
          d.s[k] = (d.s[k] ?? 0) + l.bloques;
          if (l.aviso) d.avisos!.push(`${l.producto} → ${l.aviso}`);
        }
        for (const x of r.ignoradas) (dias[x.fecha] ??= { s: {}, no: [], avisos: [] }).no.push(`${x.producto} → «${x.texto}»`);
        return { origen: 'hoja' as const, error: null, url: CORTE_SHEET_URL, dias };
      },
      (e: unknown) => ({ origen: 'embebido' as const, error: e instanceof Error ? e.message : 'No se pudo leer la hoja', url: CORTE_SHEET_URL, dias: {} as Record<string, MaiCorteDia> })
    );

    return { hoy, corte } satisfies MaiVivo;
  });
};
