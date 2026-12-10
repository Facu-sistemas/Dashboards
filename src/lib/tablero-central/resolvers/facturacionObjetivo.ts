import { getFacturacionGerencia } from '@/lib/odoo/facturacion-gerencia';
import { fmtNum, objetivoProrrateado, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Facturación vs objetivo (%), la misma cuenta de Gerencia General > Facturación: facturado en $ (sin IVA, neto de notas de crédito
 * reales) ÷ "OBJETIVO $ CONSENSUADO" de la hoja "Facturacion($)" del tablero de gestión de Odoo, prorrateado a los días hábiles transcurridos si el mes está en curso.
 */
export const facturacionObjetivo: Resolver = async ({ mes }) => {
  const data = await getFacturacionGerencia(Number(mes.slice(0, 4)));
  const i = Number(mes.slice(5, 7)) - 1;
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const real = data.real.totalPesos[i] ?? 0;
  const obj = objetivoProrrateado(data.objetivo.totalPesos[i] ?? 0, data.diasTranscurridos[i] ?? 0, data.diasTotal[i] ?? 0);
  const r = razon(real, obj);
  if (r === null) return { valor: null, detalle: 'No hay objetivo de facturación en $ cargado para el mes en el tablero de gestión de Odoo' };
  return { valor: r * 100, detalle: `Facturado $${fmtNum(real)} ÷ objetivo $${fmtNum(obj)} (consensuado del mes a la fecha, por días hábiles)` };
};
