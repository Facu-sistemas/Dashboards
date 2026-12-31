import type { DehydratedState } from '@tanstack/react-query';
import { estadoGuardado } from './gerencia-cache';
import { getArgentinaTodayIso } from './odoo/oee';

/** Lo último calculado, sin consultar a Odoo: la página sale al instante y el navegador lo refresca. */
export function buildVentasGerenciaDehydratedState(): Promise<DehydratedState> {
  return estadoGuardado([{ queryKey: ['ventas-gerencia'], nombre: `ventas-gerencia-v2:${getArgentinaTodayIso().slice(0, 4)}` }]);
}
