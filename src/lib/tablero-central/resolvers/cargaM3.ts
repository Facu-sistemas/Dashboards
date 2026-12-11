import { getCargaMesResumen } from '@/lib/odoo/logistica-carga';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Carga de m³ vs objetivo (%), la misma cuenta de Logística > Avance de carga: m³ de los movimientos WH/Existencias → WH/Salida
 * hechos en el mes ÷ objetivo de facturación consensuado (colchones y sillones) convertido a m³. En el mes en curso el objetivo es
 * la capacidad acumulada a hoy (días hábiles + parte de la jornada); en un mes cerrado, el objetivo mensual completo.
 */
export const cargaM3: Resolver = async ({ mes }) => {
  const r = await getCargaMesResumen(mes);
  if (!r) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  if (r.pct === null) return { valor: null, detalle: 'No hay objetivo de facturación en unidades cargado para el mes en el tablero de gestión de Odoo' };
  return {
    valor: r.pct,
    detalle: `${fmtNum(r.m3Mes)} m³ cargados ÷ ${fmtNum(r.capacidadM3)} m³ ${r.enCurso ? 'de capacidad acumulada a hoy' : 'de objetivo del mes'} (objetivo mensual: ${fmtNum(r.objetivoMensualM3)} m³)`,
  };
};
