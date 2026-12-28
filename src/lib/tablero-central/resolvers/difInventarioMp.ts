import type { Resolver } from './tipos';
import { getAjustesInventario } from '@/lib/odoo/ajustes-inventario';
import { desvioAcumuladoMp } from './difInventarioMpCalc';

const redondear = (n: number) => Math.round(n * 100) / 100;
const fmtM = (n: number) => `$${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(n / 1e6)} M`;

/**
 * Diferencia de inventario ACUMULADA: de enero al mes pedido, ajustes netos de materia prima e intermedios (todos los motivos, sin
 * Scrap) sobre la materia prima consumida en producción en ese mismo lapso. Es el número de Planta > Ajustes de inventario, vista
 * «Materia prima e intermedios», en «Acumulado»; se toma en valor absoluto porque el objetivo es un tope (un faltante o un sobrante
 * igual de grande desvían igual). Como cada mes devuelve el acumulado a esa fecha, la línea de la tarjeta también es acumulada.
 */
export const difInventarioMp: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const r = await getAjustesInventario(year);
  const { neto, base, pct, objetivo } = desvioAcumuladoMp(r.vistas.almacen.filas, r.base.materiaPrima, r.base.objetivoMateriaPrima, i);
  if (pct == null) return { valor: null, serieAcumulada: true, detalle: 'No hay consumo de materia prima registrado en el año hasta ese mes' };
  return {
    valor: redondear(Math.abs(pct)),
    objetivo,
    serieAcumulada: true,
    detalle: `Acumulado desde enero: ajustes netos ${fmtM(neto)} / consumo de materia prima ${fmtM(base)} = ${redondear(pct)}%`,
  };
};
