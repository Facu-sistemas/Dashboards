import { leer5s } from '@/lib/supabase/calidad-5s';
import { armarSeguimiento, nombreMes } from '@/components/calidad/s5-calc';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Auditoría 5S (puntos, 0 a 100): el promedio de las áreas auditadas en el mes, el mismo "general" que muestra
 * Gestión de Calidad > 5S (por área vale la última auditoría del mes; el exterior promedia sus sectores). Solo lectura.
 */
export const auditoria5s: Resolver = async ({ mes }) => {
  const { disponible, auditorias } = await leer5s();
  if (!disponible) return { valor: null, detalle: 'La tabla de auditorías 5S no está disponible' };
