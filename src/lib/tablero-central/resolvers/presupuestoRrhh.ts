import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { datosPresupuesto } from '@/lib/odoo/presupuesto-areas';
import { fmtNum } from './calculos-comercial';
import { utilizacionDeAreas } from './presupuestoAreasCalc';
import type { Resolver } from './tipos';

const CUENTA_RRHH = 'RECURSOS HUMANOS';

/**
 * Utilización del presupuesto de RRHH (%), acumulado del año hasta el mes: la cuenta analítica RECURSOS HUMANOS calculada igual
 * que en Finanzas > Presupuestos (presupuesto aprobado de Frontera Living contra asientos). El mes en curso entra proporcional a
 * los días corridos. Solo lectura.
 */
export const presupuestoRrhh: Resolver = async ({ mes }) => {
  const anio = mes.slice(0, 4);
  const hoy = hoyArgentina();
  if (mes > mesDe(hoy)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  const d = await datosPresupuesto(anio, 'frontera');
  const enCurso = mes === mesDe(hoy);
  const diasMes = new Date(Date.UTC(Number(anio), Number(mes.slice(5, 7)), 0)).getUTCDate();
  const fraccion = enCurso ? Number(hoy.slice(8, 10)) / diasMes : 1;
  const u = d && utilizacionDeAreas([CUENTA_RRHH], mes, fraccion, d.lineasSub, d.apuntes, d.posicionDeCuenta, d.subDe);
  if (!u || u.planAcum <= 0) return { valor: null, detalle: 'No hay presupuesto de RRHH cargado en Odoo para el período' };
  return {
    valor: (u.realAcum / u.planAcum) * 100,
    detalle: `Gasto real $${fmtNum(u.realAcum)} ÷ presupuesto $${fmtNum(u.planAcum)}, enero a ${mes.slice(5, 7)}/${anio}${enCurso ? ' (el mes en curso, proporcional a los días corridos)' : ''} (Odoo: presupuesto aprobado, cuenta analítica ${CUENTA_RRHH})`,
  };
};
