import { hoyArgentina } from '@/lib/calidad-sgc-mes';
import { corteDelMes, resumenMejoras, resumenProyectos } from '@/lib/desarrollo-producto';
import { getFabricadoPorDia } from '@/lib/odoo/desarrollo-producto';
import { leerMejoras, leerProyectos } from '@/lib/supabase/desarrollo-producto';
import { fmtNum } from './calculos-comercial';
import type { Resolver } from './tipos';

const FALTA_TABLA = 'Falta crear las tablas de Desarrollo de producto en Supabase';

/** COM-05: ahorro del año en $ M de las mejoras validadas, el mismo número que Comercial > Desarrollo de producto. */
export const ahorroDesarrollo: Resolver = async ({ mes }) => {
  const corte = corteDelMes(mes, hoyArgentina());
  if (!corte) return { valor: null, detalle: 'El mes todavía no empezó' };
  const mejoras = await leerMejoras();
  if (!mejoras) return { valor: null, detalle: FALTA_TABLA };
  const vigentes = mejoras.filter((m) => m.fecha <= corte);
  const r = resumenMejoras(vigentes, await getFabricadoPorDia(vigentes.flatMap((m) => m.productos.map((p) => p.id)), Number(mes.slice(0, 4))), corte);
  const pend = r.pendientes ? `. Sin validar: ${fmtNum(r.pendientes)} por $ ${fmtNum(Math.round(r.pendiente))}, no suman` : '';
  if (r.validado == null) return { valor: null, detalle: `Todavía no hay mejoras validadas${pend}` };
  return {
    valor: r.validado / 1_000_000,
    serieAcumulada: true,
    detalle: `$ ${fmtNum(Math.round(r.validado))} de ${fmtNum(r.validadas)} ${r.validadas === 1 ? 'mejora validada' : 'mejoras validadas'}, de enero a la fecha${pend}`,
  };
};

/** COM-06: avance real ÷ avance esperado a la fecha de los productos nuevos, el mismo número que Comercial > Desarrollo de producto. */
export const productosNuevos: Resolver = async ({ mes }) => {
  const corte = corteDelMes(mes, hoyArgentina());
  if (!corte) return { valor: null, detalle: 'El mes todavía no empezó' };
  const proyectos = await leerProyectos();
  if (!proyectos) return { valor: null, detalle: FALTA_TABLA };
  const r = resumenProyectos(proyectos, corte);
  if (r.valor == null) return { valor: null, detalle: proyectos.length ? 'Ningún proyecto tiene etapas vencidas ni terminadas a esa fecha' : 'Todavía no hay proyectos cargados' };
  return {
    valor: r.valor,
    serieAcumulada: true,
    detalle: `Promedio de ${fmtNum(r.medidos)} ${r.medidos === 1 ? 'proyecto' : 'proyectos'}; ${fmtNum(r.atrasados)} con atraso`,
    secundario: { etiqueta: 'Lanzados en el año:', texto: fmtNum(r.lanzadosAnio), ayuda: 'Productos nuevos con la etapa «Lanzado» terminada en el año, hasta la fecha del dato' },
  };
};
