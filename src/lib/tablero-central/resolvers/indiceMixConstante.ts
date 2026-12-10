import { getFacturacionGerencia } from '@/lib/odoo/facturacion-gerencia';
import { getObjetivosGerencia } from '@/lib/odoo/gerencia-objetivos';
import { fmtNum, fmtPesos, indiceMixConstante as calcular, razon } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Índice a mix constante (%): las unidades del plan de venta valuadas al ticket real del mes ÷ las mismas unidades al ticket
 * objetivo. El ticket real es el de Gerencia General > Facturación ($) (ventas netas, con descuento y sin flete ÷ unidades).
 * No se prorratea por días hábiles: un precio no depende de cuánto va del mes.
 */
export const indiceMixConstante: Resolver = async ({ mes }) => {
  const year = Number(mes.slice(0, 4));
  const i = Number(mes.slice(5, 7)) - 1;
  const [data, obj] = await Promise.all([getFacturacionGerencia(year), getObjetivosGerencia(year)]);
  if (i + 1 > data.mesesConDatos) return { valor: null, detalle: 'El mes todavía no ocurrió' };

  const plan = { sillones: obj.ventas.sillones, colchones: obj.ventas.colchones, block: obj.ventas.block, reventa: obj.ventas.reventaCant };
  const categorias = (['sillones', 'colchones', 'block', 'reventa'] as const).map((c) => ({
    nombre: c,
    plan: plan[c][i] ?? 0,
    objetivoPesos: obj.facturacionPesos[c][i] ?? 0,
    ticketReal: razon(data.real.categoriasAdm[c].neto[i] ?? 0, data.real.categoriasAdm[c].unidades[i] ?? 0),
  }));
  const r = calcular(categorias);
  if (r.indice === null) return { valor: null, detalle: 'Faltan el plan de venta o las ventas del mes para comparar los tickets' };

  const tickets = categorias
    .filter((c) => !r.afuera.includes(c.nombre))
    .map((c) => `${c.nombre} ${fmtNum(c.plan)} u. a ${fmtPesos(c.ticketReal!)} (objetivo ${fmtPesos(c.objetivoPesos / c.plan)})`);
  return {
    valor: r.indice * 100,
    detalle: `Plan al ticket real ${fmtPesos(r.real)} ÷ plan al ticket objetivo ${fmtPesos(r.objetivo)}. Tickets: ${tickets.join('; ')}.${r.afuera.length ? ` Sin plan o sin ventas, no entra: ${r.afuera.join(', ')}.` : ''}`,
  };
};
