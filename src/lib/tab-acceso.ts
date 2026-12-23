import type { TabConfig } from './areas.config';
import { puedeAdministrarRrhh, puedeRegistrarCaras, puedeVerSolicitudes } from './rrhh-permisos';
import { editarPlanCompras } from './compras-editores';

/** Cuentas de puesto (piso de planta): en Planta solo ven Calculadora Carpintería y Embalaje. */
const CUENTAS_SOLO_PUESTO = new Set(['embaladora', 'produccion']);

type UsuarioMin = { username: string; rol: string; areasPermitidas: string[]; esLider?: boolean } | undefined;

/**
 * ¿Esta persona puede ver y abrir la pestaña? Las pestañas sin `acceso` las ve cualquiera que tenga el área; las
 * restringidas se filtran en la barra de pestañas (TabsNav) y se bloquean en la ruta ([area]/[tab].astro).
 */
export function tabVisible(tab: TabConfig, usuario: UsuarioMin): boolean {
  if (!tab.acceso) return true;
  if (tab.acceso === 'admin-rrhh') return puedeAdministrarRrhh(usuario);
  if (tab.acceso === 'solicitudes') return puedeVerSolicitudes(usuario);
  if (tab.acceso === 'registrar-caras') return puedeRegistrarCaras(usuario);
  if (tab.acceso === 'editor-plan-compras') return editarPlanCompras(usuario);
  if (tab.acceso === 'planta-general') return !(usuario && usuario.rol !== 'dev' && CUENTAS_SOLO_PUESTO.has(usuario.username.trim().toLowerCase()));
  return false;
}
