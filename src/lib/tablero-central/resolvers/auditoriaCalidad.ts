import { leerCierresSgc, leerSgc } from '@/lib/supabase/calidad-sgc';
import type { Hallazgo } from '@/components/calidad/sgc-types';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Resultado de auditoría de calidad (%): de los hallazgos de las auditorías del SGC ISO 9001 (no conformidades,
 * observaciones y oportunidades de mejora), el % ya finalizado. Mes en curso: lo guardado hoy; meses anteriores: el
 * cierre mensual de esa pestaña.
 */
export const auditoriaCalidad: Resolver = async ({ mes }) => {
  let hallazgos: Hallazgo[] | undefined;
  if (mes === mesDe(hoyArgentina())) {
    hallazgos = (await leerSgc()).secciones.hallazgos?.datos as Hallazgo[] | undefined;
  } else {
    hallazgos = (await leerCierresSgc()).cierres.find((c) => c.mes === mes)?.datos.hallazgos;
  }
  if (!hallazgos?.length) return { valor: null, detalle: 'No hay hallazgos de auditoría cargados en el tablero SGC para ese mes' };
  const fin = hallazgos.filter((h) => h.estado === 'finalizado').length;
  return {
    valor: Math.round((fin / hallazgos.length) * 1000) / 10,
    detalle: `${fmtNum(fin)} de ${fmtNum(hallazgos.length)} hallazgos de auditoría finalizados en el tablero SGC ISO 9001`,
  };
};
