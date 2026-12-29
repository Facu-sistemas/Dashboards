import { leer5s } from '@/lib/supabase/calidad-5s';
import { armarSeguimiento, CLAVES_AREA, CLAVES_LINEA, nombreMes, objetivo5s, porLinea, type Linea } from '@/components/calidad/s5-calc';
import { getObjetivos5sSeguro } from '@/lib/odoo/objetivos-5s';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Auditoría 5S de una línea (%), el mismo promedio que muestra Gestión de Calidad > 5S para esa línea: entran solo las
 * auditorías de ese mes (el exterior promedia sus sectores) y la línea pondera sus áreas por puntos. Línea 3S = el resto de la planta;
 * Línea 4S = las áreas que además se evalúan en la 4ª S. Solo lectura. Si el mes en curso todavía no tiene auditorías
 * (es mensual), muestra la última disponible y lo aclara en el detalle.
 */
const auditoria5sDeLinea = (linea: Linea): Resolver => async ({ mes }) => {
  const [objetivos, { disponible, auditorias }] = await Promise.all([getObjetivos5sSeguro(), leer5s()]);
  const objetivo = objetivo5s(mes, CLAVES_LINEA[linea], objetivos);
  if (!disponible) return { valor: null, objetivo, detalle: 'La tabla de auditorías 5S no está disponible' };
  const seg = porLinea(armarSeguimiento(auditorias), linea);
  const usado =
    seg.promedios[mes] != null
      ? mes
      : mes === mesDe(hoyArgentina())
        ? [...seg.meses].reverse().find((m) => m < mes && seg.promedios[m] != null)
        : undefined;
  const valor = usado ? (seg.promedios[usado] ?? null) : null;
  if (!usado || valor == null) return { valor: null, objetivo, detalle: `Ese mes no tiene auditorías 5S de la Línea ${linea.toUpperCase()} cargadas` };
  const conDato = seg.filas.filter((f) => f.meses[usado]?.pct != null);
  const base = `Ponderado por puntos de ${fmtNum(conDato.length)} ${conDato.length === 1 ? 'área auditada' : 'áreas auditadas'} de la Línea ${linea.toUpperCase()} en el tablero 5S de Gestión de Calidad`;
  return {
    valor: Math.round(valor * 10) / 10,
    objetivo,
    mesDato: usado === mes ? undefined : usado,
    detalle: usado === mes ? base : `${base}. Último dato: ${nombreMes(usado, true)} (este mes todavía no tiene auditorías)`,
  };
};

export const auditoria5s3s = auditoria5sDeLinea('3s');
export const auditoria5s4s = auditoria5sDeLinea('4s');

/** Auditoría 5S de un área sola: la de ese mes (en el mes en curso sin auditar, la última anterior, aclarada), el mismo número que su card en Gestión de Calidad > 5S. */
const auditoria5sDeArea = (area: string): Resolver => async ({ mes }) => {
  const [objetivos, { disponible, auditorias }] = await Promise.all([getObjetivos5sSeguro(), leer5s()]);
  const objetivo = objetivo5s(mes, CLAVES_AREA[area] ?? [], objetivos);
  if (!disponible) return { valor: null, objetivo, detalle: 'La tabla de auditorías 5S no está disponible' };
  const fila = armarSeguimiento(auditorias).filas.find((f) => f.area === area);
  const usado =
    fila?.meses[mes]?.pct != null
      ? mes
      : mes === mesDe(hoyArgentina())
        ? Object.keys(fila?.meses ?? {}).sort().reverse().find((m) => m < mes && fila!.meses[m]!.pct != null)
        : undefined;
  const punto = usado ? fila!.meses[usado] : undefined;
  if (!punto || punto.pct == null) return { valor: null, objetivo, detalle: `Ese mes no tiene auditoría 5S de ${area} cargada` };
  return {
    valor: Math.round(punto.pct * 10) / 10,
    objetivo,
    mesDato: usado === mes ? undefined : usado,
    detalle: `Auditoría 5S de ${area} en el tablero de Gestión de Calidad` + (usado !== mes ? `. Último dato: ${nombreMes(usado!, true)} (este mes todavía no se auditó)` : ''),
  };
};

export const auditoria5sAlmacen = auditoria5sDeArea('Almacén');
export const auditoria5sDeposito = auditoria5sDeArea('Depósito producto terminado');
