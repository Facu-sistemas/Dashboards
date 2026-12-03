import { leerCierresSgc, leerSgc } from '@/lib/supabase/calidad-sgc';
import { resumenMatriz } from '@/components/calidad/sgc-calc';
import type { MatrizSgc } from '@/components/calidad/sgc-types';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Avance del SGC ISO 9001 (%), el "SGC general" de Gestión de Calidad > SGC ISO 9001: promedio del avance de cada área.
 * Mes en curso: lo que hay guardado hoy. Meses anteriores: el cierre mensual de esa pestaña. No usa la planilla de ejemplo.
 */
export const avanceSgc: Resolver = async ({ mes }) => {
  let general: MatrizSgc | undefined;
  if (mes === mesDe(hoyArgentina())) {
    const g = await leerSgc();
    general = g.secciones.general?.datos as MatrizSgc | undefined;
  } else {
    const { cierres } = await leerCierresSgc();
    general = cierres.find((c) => c.mes === mes)?.datos.general;
  }
  if (!general) return { valor: null, detalle: mes === mesDe(hoyArgentina()) ? 'El tablero SGC todavía no tiene la sección general guardada' : 'Ese mes no tiene cierre del tablero SGC' };
  const r = resumenMatriz(general);
  if (r.total == null) return { valor: null, detalle: 'Ningún área tiene actividades cargadas' };
  return { valor: r.total, detalle: `Promedio del avance de ${fmtNum(r.conDatos)} áreas con datos en el tablero SGC ISO 9001` };
};
