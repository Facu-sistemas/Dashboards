import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { getPresupuestoAreas } from '@/lib/odoo/presupuesto-areas';
import type { Resolver } from './tipos';

/**
 * GEN-03: % del presupuesto usado de enero al mes pedido, todas las áreas y ambas empresas, como Finanzas > Presupuestos con
 * «Ambas empresas» y «Todas» (las subáreas ya están dentro de su área y no se suman). A mes vencido: el mes en curso no entra
 * porque faltan gastos por cargar.
 */
export const presupuestoTotalAcumulado: Resolver = async ({ mes }) => {
  const actual = mesDe(hoyArgentina());
  const anio = Number(mes.slice(0, 4));
  const hasta = mes < actual ? Number(mes.slice(5, 7)) : Number(actual.slice(5, 7)) - 1;
  if (hasta < 1) return { valor: null, detalle: 'Todavía no hay ningún mes cerrado este año', serieAcumulada: true };

  const d = await getPresupuestoAreas(anio, 'ambas');
  let plan = 0;
  let real = 0;
  for (const a of d.areas.filter((x) => !x.esSub)) {
    for (const m of a.meses.slice(0, hasta)) {
      plan += m.plan;
      real += m.real;
    }
  }
  if (plan <= 0) return { valor: null, detalle: 'No hay presupuesto cargado en Odoo para ese período', serieAcumulada: true };
  const ultimo = `${anio}-${String(hasta).padStart(2, '0')}`;
  const millones = (n: number) => `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  return {
    valor: (real / plan) * 100,
    detalle: `Enero a mes ${hasta} de ${anio}: gasto ${millones(real)} de ${millones(plan)} presupuestados`,
    mesDato: ultimo === mes ? undefined : ultimo,
    serieAcumulada: true,
  };
};
