import { fetchNotasColchonComoCnc } from '@/lib/odoo/notas-credito-devolucion';
import { monthBounds } from '@/lib/date';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

/** Primer mes con el criterio de motivo/nota de la N/C cargado en Odoo (mismo corte que Calidad CNC). */
const DESDE = '2026-10';

/**
 * Costo de la no calidad ($M): suma sin IVA de las notas de crédito posteadas del mes que cuentan para CNC
 * (error de facturación, garantía real, etc. con "¿Cuenta?" = Sí, importe >= mínimo). Fuente única:
 * fetchNotasColchonComoCnc (la misma que usa Gerencia > Calidad CNC). No suma flete ni horas de reparación.
 */
export const costoNoCalidad: Resolver = async ({ mes }) => {
  if (mes < DESDE) return { valor: null, detalle: 'Antes de octubre 2026 las notas de crédito no tienen motivo/nota cargados en Odoo' };
  const { start, endExclusive } = monthBounds(mes);
  const notas = (await fetchNotasColchonComoCnc(start)).filter((n) => n.invoiceDate >= start && n.invoiceDate < endExclusive);
  const total = notas.reduce((s, n) => s + n.amountUntaxed, 0);
  return {
    valor: total / 1e6,
    detalle: `${notas.length} notas de crédito que cuentan para CNC (sin IVA) suman $${fmtNum(total)}. No incluye flete ni horas de reparación.`,
  };
};
