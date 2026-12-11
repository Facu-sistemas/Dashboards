import { getCostoLogisticoPct } from '@/lib/odoo/logistica-costos';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { fmtPesos } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Costo logístico total vs facturación (%): gastos del plan analítico LOGÍSTICA del mes (Contabilidad > Reportes analíticos:
 * Transporte de terceros, Transporte propio y Depósito, de las dos empresas) ÷ facturación total del mes en pesos (la de Gerencia:
 * sin IVA y neta de notas de crédito). El detalle del mes está en Logística > Costos logísticos.
 */
export const costoLogistico: Resolver = async ({ mes }) => {
  const { pct, gastos, facturacion } = await getCostoLogisticoPct(mes);
  if (!(facturacion > 0)) return { valor: null, detalle: 'El mes no tiene facturación todavía' };
  if (pct === null) return { valor: null, detalle: 'No hay gastos cargados en el plan analítico Logística para el mes' };
  const desglose = Object.entries(gastos.porCuenta)
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => `${c} ${fmtPesos(v)}`)
    .join(' · ');
  const enCurso = mes === getArgentinaTodayIso().slice(0, 7);
  return {
    valor: pct,
    detalle:
      `Gastos del plan analítico Logística ${fmtPesos(gastos.total)} (${desglose}) ÷ facturación total ${fmtPesos(facturacion)}.` +
      (enCurso ? ' Mes en curso: los gastos se cargan al contabilizar las facturas de los proveedores, el valor puede estar incompleto.' : ''),
  };
};
