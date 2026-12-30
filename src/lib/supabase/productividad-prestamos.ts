import { getSupabaseAdminClient } from './admin';
import { getDotacionOdoo } from '@/lib/odoo/dotacion';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { leerEstadoDotacion } from './dotacion';
import { prestamosDelDia } from '@/lib/dotacion';
import type { Sector } from '@/lib/productividad-puestos';
import type { PrestamoFila } from '@/lib/productividad-prestamos';

/**
 * Foto diaria de los préstamos Living ↔ Colchones (docs/productividad-prestamos.sql). El préstamo cambia todos los días en
 * «Líneas y dotación» y no se puede reconstruir después, así que se guarda la foto del día cada vez que alguien abre Productividad
 * o guarda Dotación (como mucho una cada 10 minutos por instancia). La última foto del día es la que vale.
 */

const SECTOR_DE_AREA = { Living: 'living', Colchones: 'colchones' } as const;
const CADA_MS = 10 * 60_000;
let ultimaFoto = 0;

export async function leerPrestamos(desde: string, hasta: string): Promise<{ disponible: boolean; primeraFoto: string | null; fotos: Set<string>; filas: PrestamoFila[] }> {
  const db = getSupabaseAdminClient();
  const [primera, fotos, filas] = await Promise.all([
    db.from('productividad_prestamos_fotos').select('dia').order('dia', { ascending: true }).limit(1),
    db.from('productividad_prestamos_fotos').select('dia').gte('dia', desde).lt('dia', hasta).limit(5000),
    db.from('productividad_prestamos').select('dia, empleado_id, destino').gte('dia', desde).lt('dia', hasta).limit(20000),
  ]);
  const error = primera.error ?? fotos.error ?? filas.error;
  if (error) {
    console.error('[productividad-prestamos]', error.message);
    return { disponible: false, primeraFoto: null, fotos: new Set(), filas: [] };
  }
  return {
    disponible: true,
    primeraFoto: (primera.data?.[0]?.dia as string | undefined) ?? null,
    fotos: new Set((fotos.data ?? []).map((r) => r.dia as string)),
    filas: (filas.data ?? []).map((r) => ({ dia: r.dia as string, empleadoId: Number(r.empleado_id), destino: r.destino as Sector })),
  };
}

/** Guarda la foto de `dia` (hoy, o un día pasado que se corrigió en Dotación). Nunca tira error: si falla (tabla inexistente, Odoo caído) solo avisa en el log. `forzar` salta el límite de 10 minutos. */
export async function registrarFotoPrestamos(usuario = 'sistema', forzar = false, dia = getArgentinaTodayIso()): Promise<void> {
  if (!forzar && Date.now() - ultimaFoto < CADA_MS) return;
  ultimaFoto = Date.now();
  try {
    // Un día futuro todavía no pasó, y más atrás de la ventana no se conocen las ausencias: ahí no hay foto que sacar.
    if (dia > getArgentinaTodayIso()) return;
    const [odoo, guardado] = await Promise.all([getDotacionOdoo(), leerEstadoDotacion(dia)]);
    if (dia < odoo.desde) return;
    // Sin la tabla de dotación no hay estado real: una foto vacía diría «nadie prestado» y sería falso.
    if (!guardado.disponible) return;
    const prestamos = prestamosDelDia(guardado.estado, odoo.personas, odoo.ausencias, dia);
    const db = getSupabaseAdminClient();
    const f = await db.from('productividad_prestamos_fotos').upsert({ dia, tomada_por: usuario, tomada_at: new Date().toISOString() });
    if (f.error) throw new Error(f.error.message);
    const d = await db.from('productividad_prestamos').delete().eq('dia', dia);
    if (d.error) throw new Error(d.error.message);
    if (prestamos.length === 0) return;
    const i = await db.from('productividad_prestamos').insert(
      prestamos.map((p) => ({
        dia,
        empleado_id: p.empleadoId,
        nombre: p.nombre,
        origen: SECTOR_DE_AREA[p.origen],
        destino: SECTOR_DE_AREA[p.destino],
        linea: p.linea,
        puesto: p.puesto,
        tipo: p.tipo,
      }))
    );
    if (i.error) throw new Error(i.error.message);
  } catch (e) {
    ultimaFoto = 0;
    console.error('[productividad-prestamos] foto del día', (e as Error).message);
  }
}
