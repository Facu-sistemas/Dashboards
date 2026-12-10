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
  const seg = armarSeguimiento(auditorias);
  // Mes en curso sin auditorías todavía (es mensual): se muestra la última disponible, marcada en el detalle.
  const usado = seg.promedios[mes] != null ? mes : mes === mesDe(hoyArgentina()) ? [...seg.meses].reverse().find((m) => m < mes && seg.promedios[m] != null) : undefined;
  const valor = usado ? seg.promedios[usado] ?? null : null;
  if (!usado || valor == null) return { valor: null, detalle: 'Ese mes no tiene auditorías 5S cargadas' };
  const areas = seg.filas.filter((f) => f.meses[usado]?.pct != null).length;
  const base = `Promedio de ${fmtNum(areas)} áreas auditadas en el tablero 5S de Gestión de Calidad`;
  return {
    valor: Math.round(valor * 10) / 10,
    detalle: usado === mes ? base : `${base}. Último dato: ${nombreMes(usado, true)} (este mes todavía no tiene auditorías)`,
  };
};
  const areas = seg.filas.filter((f) => f.meses[mes]?.pct != null).length;
  return {
    valor: Math.round(valor * 10) / 10,
    detalle: `Promedio de ${fmtNum(areas)} áreas auditadas en el tablero 5S de Gestión de Calidad`,
  };
};
