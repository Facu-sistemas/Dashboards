import { getMantenimiento } from '@/lib/odoo/mantenimiento';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { preventivoVsCorrectivo, ultimoDiaDeMes } from '@/lib/mantenimiento';
import type { Resolver } from './tipos';

const hs = (n: number) => `${n.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} hs`;

/**
 * Preventivo vs correctivo: horas de parada de las solicitudes de mantenimiento preventivas ÷ horas de parada de todas, del mes.
 * Es el mismo cálculo del bloque «Preventivo vs correctivo» de Planta > Mantenimiento (src/lib/mantenimiento.ts), todas las máquinas.
 */
export const prevVsCorrectivo: Resolver = async ({ mes }) => {
  const hoy = getArgentinaTodayIso();
  if (`${mes}-01` > hoy) return { valor: null, detalle: 'El mes todavía no empezó' };
  const fin = ultimoDiaDeMes(mes);
  const r = await getMantenimiento(`${mes}-01`, fin < hoy ? fin : hoy);
  const x = preventivoVsCorrectivo(r.paradas);
  if (x.pctPreventivo === null) return { valor: null, detalle: 'No hay horas de parada de mantenimiento cargadas ese mes' };
  return {
    valor: x.pctPreventivo,
    secundario: { etiqueta: 'Correctivo', texto: hs(x.horasCorrectivo), ayuda: 'Horas de parada de las solicitudes de mantenimiento correctivo del mes (falla o rotura).' },
    detalle: `Preventivo ${hs(x.horasPreventivo)} de ${hs(x.horasTotal)} de parada (preventivo ${hs(x.horasPreventivo)} + correctivo ${hs(x.horasCorrectivo)}), todas las máquinas`,
  };
};
