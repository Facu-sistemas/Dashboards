import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { datosPresupuesto } from '@/lib/odoo/presupuesto-areas';
import { mesAMostrar, notaMesCerrado, periodosPresupuesto, utilizacionDeAreas } from './presupuestoAreasCalc';
import type { Resolver } from './tipos';

/**
 * Utilización del presupuesto del área (%) en el mes: gasto contable ÷ presupuesto. El presupuesto son las líneas de Odoo del
 * presupuesto (Frontera Living aprobado + Presupuesto confirmado) cuyo "Plan analítico" es el área; el real, los asientos de las cuentas de esas posiciones repartidos por su
 * distribución analítica (el "importe práctico" de Odoo no sirve: en las líneas sin cuenta analítica repite el total de la empresa).
 * El mes en curso no se mide (los sueldos y varias facturas se cargan al mes siguiente): muestra el último mes cerrado.
 */
const presupuestoDe =
  (...areas: string[]): Resolver =>
  async ({ mes: pedido }) => {
    const actual = mesDe(hoyArgentina());
    if (pedido > actual) return { valor: null, detalle: 'El mes todavía no ocurrió' };
    const mes = mesAMostrar(pedido, actual);
    // Las dos empresas, como GEN-03 y como abre el detalle (Finanzas > Presupuestos con «Ambas empresas»).
    const datos = await datosPresupuesto(mes.slice(0, 4), 'ambas');
    if (!datos) return { valor: null, detalle: 'No hay presupuesto aprobado de ese año en Odoo' };
    const del = (m: string) => utilizacionDeAreas(areas, m, 1, datos.lineas, datos.apuntes, datos.posicionDeCuenta, datos.areaDe);
    const u = del(mes);
    const periodos = periodosPresupuesto(pedido, mes, del);
    if (u.plan <= 0) return { periodos, valor: null, detalle: 'El área no tiene presupuesto cargado para el mes' };
    const M = (n: number) => `$${(n / 1e6).toFixed(1)} M`;
    const pasadas = u.desvios.slice(0, 3).map((d) => `${d.posicion} ${M(d.real)} de ${M(d.plan)}`);
    return {
      valor: (u.real / u.plan) * 100,
      periodos,
      mesDato: mes === pedido ? undefined : mes,
      secundario: {
        etiqueta: 'Acumulado año',
        texto: u.planAcum > 0 ? `${((u.realAcum / u.planAcum) * 100).toFixed(1)}%` : '—',
        ayuda: `Gasto ${M(u.realAcum)} de ${M(u.planAcum)} presupuestados de enero a ${mes.slice(5, 7)}/${mes.slice(0, 4)}.`,
      },
      detalle: `${notaMesCerrado(pedido, mes)}Gasto ${M(u.real)} de ${M(u.plan)} presupuestados, sumando las dos empresas.${pasadas.length ? ` Más pasadas: ${pasadas.join('; ')}.` : ''}`,
    };
  };

export const presupuestoComercial = presupuestoDe('COMERCIAL', 'DISEÑO');
export const presupuestoProduccion = presupuestoDe('PRODUCCION');
export const presupuestoLogistica = presupuestoDe('LOGISTICA');
export const presupuestoAdministracion = presupuestoDe('ADMINISTRACION', 'COMPRAS');
