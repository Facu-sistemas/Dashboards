import { getFacturacionGerencia } from '@/lib/odoo/facturacion-gerencia';
import { fmtNum, fmtPesos, indiceMixDelPeriodo } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Índice a mix constante (%): las unidades del plan de venta valuadas al ticket real del mes ÷ las mismas unidades al ticket
 * objetivo. Misma cuenta que la tarjeta de Gerencia General > Facturación ($). No se prorratea por días hábiles: un precio
 * no depende de cuánto va del mes.
 */
export const indiceMixConstante: Resolver = async ({ mes }) => {
  const i = Number(mes.slice(5, 7)) - 1;
  const data = await getFacturacionGerencia(Number(mes.slice(0, 4)));
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const r = indiceMixDelPeriodo(data, [i]);
  if (r.indice === null) return { valor: null, detalle: 'Faltan el plan de venta o las ventas del mes para comparar los tickets' };

  const tickets = r.filas.filter((f) => f.plan > 0).map((f) => `${f.clave} ${fmtNum(f.plan)} u. a ${fmtPesos(f.real / f.plan)} (objetivo ${fmtPesos(f.objetivo / f.plan)})`);
  const afuera = r.filas.filter((f) => f.afuera > 0).map((f) => f.clave);
  return {
    valor: r.indice * 100,
    detalle: `Plan al ticket real ${fmtPesos(r.real)} ÷ plan al ticket objetivo ${fmtPesos(r.objetivo)}. Tickets: ${tickets.join('; ')}.${afuera.length ? ` Sin plan o sin ventas, no entra: ${afuera.join(', ')}.` : ''}`,
  };
};
