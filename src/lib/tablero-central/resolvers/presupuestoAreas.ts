import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { datosPresupuesto } from '@/lib/odoo/presupuesto-areas';
import { utilizacionDeAreas } from './presupuestoAreasCalc';
import type { Resolver } from './tipos';

/**
 * Utilización del presupuesto del área (%) en el mes: gasto contable ÷ presupuesto. El presupuesto son las líneas de Odoo del
 * presupuesto aprobado cuyo "Plan analítico" es el área; el real, los asientos de las cuentas de esas posiciones repartidos por su
 * distribución analítica (el "importe práctico" de Odoo no sirve: en las líneas sin cuenta analítica repite el total de la empresa).
 */
const presupuestoDe =
  (...areas: string[]): Resolver =>
  async ({ mes }) => {
    const hoy = hoyArgentina();
    if (mes > mesDe(hoy)) return { valor: null, detalle: 'El mes todavía no ocurrió' };
    // El tablero mide Frontera Living (presupuesto aprobado). La misma lectura que Finanzas > Presupuestos.
    const datos = await datosPresupuesto(mes.slice(0, 4), 'frontera');
    if (!datos) return { valor: null, detalle: 'No hay presupuesto aprobado de ese año en Odoo' };
    const enCurso = mes === mesDe(hoy);
    const diasMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
    const fraccion = enCurso ? Number(hoy.slice(8, 10)) / diasMes : 1;
    const u = utilizacionDeAreas(areas, mes, fraccion, datos.lineas, datos.apuntes, datos.posicionDeCuenta, datos.areaDe);
    if (u.plan <= 0) return { valor: null, detalle: 'El área no tiene presupuesto cargado para el mes' };
    const M = (n: number) => `$${(n / 1e6).toFixed(1)} M`;
    const pasadas = u.desvios.slice(0, 3).map((d) => `${d.posicion} ${M(d.real)} de ${M(d.plan)}`);
    return {
      valor: (u.real / u.plan) * 100,
      secundario: {
        etiqueta: 'Acumulado año',
        texto: u.planAcum > 0 ? `${((u.realAcum / u.planAcum) * 100).toFixed(1)}%` : '—',
        ayuda: `Gasto ${M(u.realAcum)} de ${M(u.planAcum)} presupuestados de enero a este mes.`,
      },
      detalle: `Gasto ${M(u.real)} de ${M(u.plan)} presupuestados${enCurso ? ' (presupuesto proporcional a los días corridos)' : ''}.${pasadas.length ? ` Más pasadas: ${pasadas.join('; ')}.` : ''}`,
    };
  };

export const presupuestoComercial = presupuestoDe('COMERCIAL', 'DISEÑO');
export const presupuestoProduccion = presupuestoDe('PRODUCCION');
