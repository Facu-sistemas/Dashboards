import type { DehydratedState } from '@tanstack/react-query';
import { estadoGuardado } from './gerencia-cache';
import { getArgentinaTodayIso } from './odoo/oee';

/** Lo último calculado, sin consultar a Odoo: la página sale al instante y el navegador lo refresca. */
export function buildFacturacionGerenciaDehydratedState(): Promise<DehydratedState> {
  return estadoGuardado([{ queryKey: ['facturacion-gerencia'], nombre: `facturacion-gerencia-v2:${getArgentinaTodayIso().slice(0, 4)}` }]);
}
