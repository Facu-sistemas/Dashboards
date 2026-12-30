import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { datosPresupuesto } from '@/lib/odoo/presupuesto-areas';
import { fmtNum } from './calculos-comercial';
import { mesAMostrar, notaMesCerrado, utilizacionDeAreas } from './presupuestoAreasCalc';
import type { Resolver } from './tipos';

const CUENTA_RRHH = 'RECURSOS HUMANOS';

/**
 * Utilización del presupuesto de RRHH (%), acumulado del año hasta el mes: la cuenta analítica RECURSOS HUMANOS calculada igual
 * que en Finanzas > Presupuestos con «Ambas empresas» (presupuesto contra asientos). El mes en curso no entra (los sueldos se cargan
 * al mes siguiente): muestra el acumulado al último mes cerrado. Solo lectura.
 */
export const presupuestoRrhh: Resolver = async ({ mes: pedido }) => {
  const actual = mesDe(hoyArgentina());
  if (pedido > actual) return { valor: null, detalle: 'El mes todavía no ocurrió', serieAcumulada: true };
  const mes = mesAMostrar(pedido, actual);
  const anio = mes.slice(0, 4);
  const d = await datosPresupuesto(anio, 'ambas');
  const u = d && utilizacionDeAreas([CUENTA_RRHH], mes, 1, d.lineasSub, d.apuntes, d.posicionDeCuenta, d.subDe);
  if (!u || u.planAcum <= 0) return { valor: null, detalle: 'No hay presupuesto de RRHH cargado en Odoo para el período', serieAcumulada: true };
  return {
    valor: (u.realAcum / u.planAcum) * 100,
    serieAcumulada: true,
    mesDato: mes === pedido ? undefined : mes,
    detalle: `${notaMesCerrado(pedido, mes)}Gasto real $${fmtNum(u.realAcum)} ÷ presupuesto $${fmtNum(u.planAcum)}, enero a ${mes.slice(5, 7)}/${anio} (Odoo: las dos empresas, cuenta analítica ${CUENTA_RRHH})`,
  };
};
