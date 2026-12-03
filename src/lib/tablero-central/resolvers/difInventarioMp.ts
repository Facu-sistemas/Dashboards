import type { Resolver } from './tipos';
import { getAjustesInventario } from '@/lib/odoo/ajustes-inventario';

const redondear = (n: number) => Math.round(n * 10) / 10;
const fmtM = (n: number) => `$${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(n / 1e6)} M`;

/**
 * Diferencia de inventario: ajustes de inventario del mes (neto valorizado, todos los motivos) sobre la materia prima
 * consumida en producción ese mes. Es el mismo cálculo de Planta > Ajustes de inventario ("Desvío s/ materia prima");
 * se toma en valor absoluto porque el objetivo es un tope (un faltante o un sobrante igual de grande desvían igual).
 */
export const difInventarioMp: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const r = await getAjustesInventario(year);
  const neto = r.netoValorSinFiltro[i] ?? 0;
  const consumo = r.base.materiaPrima[i] ?? 0;
  if (consumo <= 0) return { valor: null, detalle: 'No hay consumo de materia prima registrado ese mes' };
  const pct = (neto / consumo) * 100;
  return {
    valor: redondear(Math.abs(pct)),
    detalle: `Ajustes netos ${fmtM(neto)} / consumo de materia prima ${fmtM(consumo)} = ${redondear(pct)}%`,
  };
};
