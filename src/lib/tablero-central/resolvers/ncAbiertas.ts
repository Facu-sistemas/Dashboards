import { leerCierresSgc, leerSgc } from '@/lib/supabase/calidad-sgc';
import { abiertasPorDueno, nombreDueno, OBJETIVO_NC_ABIERTAS, type DuenoSgc } from '@/components/calidad/sgc-duenos';
import type { Hallazgo } from '@/components/calidad/sgc-types';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import type { Resolver } from './tipos';

/**
 * No conformidades abiertas de un dueño (Producción, Comercial, Logística, Administración), la misma cuenta que las cards de
 * Gestión de Calidad > SGC ISO 9001 > No conformidades. Objetivo: cero. Lo finalizado no cuenta.
 * Mes en curso: lo guardado hoy. Meses anteriores: la foto del cierre mensual de esa pestaña.
 */
export const ncAbiertasDe = (dueno: DuenoSgc): Resolver => async ({ mes }) => {
  let hallazgos: Hallazgo[] | undefined;
  const enCurso = mes === mesDe(hoyArgentina());
  if (enCurso) {
    const g = await leerSgc();
    hallazgos = g.secciones.hallazgos?.datos as Hallazgo[] | undefined;
  } else {
    const { cierres } = await leerCierresSgc();
    hallazgos = cierres.find((c) => c.mes === mes)?.datos.hallazgos;
  }
  if (!Array.isArray(hallazgos)) return { valor: null, detalle: enCurso ? 'El tablero SGC todavía no tiene hallazgos guardados' : 'Ese mes no tiene cierre del tablero SGC' };
  const r = abiertasPorDueno(hallazgos)[dueno];
  const quienes = r.porResponsable.map(([n, c]) => `${n}: ${c}`).join(' · ');
  return {
    valor: r.abiertas,
    objetivo: OBJETIVO_NC_ABIERTAS,
    detalle: `${r.abiertas} hallazgos abiertos de ${nombreDueno(dueno)} (${r.sin} sin tratamiento, ${r.proc} en proceso)${quienes ? `. ${quienes}` : ''}`,
  };
};
