import { getEstadoResultados } from '@/lib/odoo/estado-resultados';
import { getObjetivosRentabilidadSeguro } from '@/lib/odoo/objetivos-rentabilidad';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import type { Resolver } from './tipos';

/**
 * GEN-01: % de rentabilidad acumulada de enero al mes pedido, el de Gerencia General > Estado de resultados
 * (ganancia ÷ (ventas netas + flete), sobre los pesos sumados: no promedia los %). A mes vencido: el mes en curso
 * no entra porque faltan gastos por cargar. Objetivo: fila Acumulada del bloque RENTABILIDAD de la hoja del año en Odoo, la del
 * mismo mes hasta el que llega el valor; sin cargar, el fijo del catálogo.
 */
export const rentabilidadAcumulada: Resolver = async ({ mes }) => {
  const actual = mesDe(hoyArgentina());
  const anio = Number(mes.slice(0, 4));
  // Último mes cerrado hasta el pedido. En enero del año en curso todavía no hay ninguno.
  const hasta = mes < actual ? Number(mes.slice(5, 7)) : Number(actual.slice(5, 7)) - 1;
  const acumulada = (await getObjetivosRentabilidadSeguro(anio))?.acumulada;
  if (hasta < 1) return { valor: null, objetivo: acumulada?.[0] ?? undefined, detalle: 'Todavía no hay ningún mes cerrado este año', serieAcumulada: true };

  let ganancia = 0;
  let ventas = 0;
  // De a un mes: cada uno ya pide varias consultas en paralelo a Odoo (y queda en caché).
  for (let i = 0; i < hasta; i++) {
    const { lineas } = await getEstadoResultados(anio, `M${i}`);
    const total = (clave: string) => lineas.find((l) => l.clave === clave)?.valores.total ?? 0;
    ganancia += total('ganancia');
    ventas += total('ventas') + total('flete');
  }
  const ultimo = `${anio}-${String(hasta).padStart(2, '0')}`;
  const millones = (n: number) => `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  const objetivo = acumulada?.[hasta - 1] ?? undefined;
  return {
    objetivo,
    valor: ventas ? (ganancia / ventas) * 100 : null,
    detalle: `Enero a mes ${hasta} de ${anio}: ganancia ${millones(ganancia)} ÷ ventas con flete ${millones(ventas)}. ${objetivo === undefined ? 'Objetivo fijo: ese mes no está cargado en Odoo' : `Objetivo: Acumulada de ${ultimo.slice(5)}/${anio} en Odoo`}`,
    mesDato: ultimo === mes ? undefined : ultimo,
    serieAcumulada: true,
  };
};
