import type { Resolver } from './tipos';
import { costoNoCalidad, costoNoCalidadComercial, costoNoCalidadLogistica, costoNoCalidadProduccion } from './costoNoCalidad';
import { indiceMixConstante } from './indiceMixConstante';
import { saludCliente } from './saludCliente';
import { planVenta } from './planVenta';
import { difInventarioPf } from './difInventarioPf';
import { cumplPlanificacion } from './cumplPlanificacion';
import { planConsensuado } from './planConsensuado';
import { difInventarioMp } from './difInventarioMp';
import { ausentismo } from './ausentismo';
import { califProveedores } from './califProveedores';
import { comprasUrgentes } from './comprasUrgentes';
import { inventarioInmovilizado } from './inventarioInmovilizado';
import { costoFinanciero } from './costoFinanciero';
import { presupuestoAdministracion, presupuestoComercial, presupuestoLogistica, presupuestoProduccion } from './presupuestoAreas';
import { presupuestoCompras } from './presupuestoCompras';
import { rotacionPersonal } from './rotacionPersonal';
import { desvioEntrega } from './desvioEntrega';
import { demoraLogisticaDespacho } from './demoraLogisticaDespacho';
import { facturacionObjetivo } from './facturacionObjetivo';
import { avanceSgc } from './avanceSgc';
import { presupuestoRrhh } from './presupuestoRrhh';
import { saludCartera } from './saludCartera';
import { clientesActivosMeta } from './clientesActivosMeta';
import { reventaObjetivo } from './reventaObjetivo';
import { cargaM3 } from './cargaM3';
import { costoLogistico } from './costoLogistico';
import { costoM3 } from './costoM3';
import { participacionKanban } from './participacionKanban';
import { capitalListoDespachar } from './capitalListoDespachar';
import { stockSinPedido } from './stockSinPedido';
import { auditoria5s3s, auditoria5s4s, auditoria5sAlmacen, auditoria5sDeposito, auditoria5sGlobal } from './auditoria5s';
import { productividadMo } from './productividadMo';
import { scrap } from './scrap';
import { plazoProduccionColchones, plazoProduccionSillones } from './plazoProduccion';
import { prevVsCorrectivo } from './prevVsCorrectivo';
import { ncAbiertasDe } from './ncAbiertas';
import { ahorroDesarrollo, productosNuevos } from './desarrolloProducto';
import { rentabilidadAcumulada } from './rentabilidadAcumulada';
import { presupuestoTotalAcumulado } from './presupuestoTotal';

/**
 * Registro de resolvers por clave (la del campo `resolver` del catálogo). Los indicadores cuya clave no está acá se
 * muestran como "Sin dato". Cada resolver es solo lectura.
 */
export const RESOLVERS: Record<string, Resolver> = {
  rentabilidadAcumulada,
  presupuestoTotalAcumulado,
  costoNoCalidad,
  costoNoCalidadComercial,
  costoNoCalidadProduccion,
  costoNoCalidadLogistica,
  indiceMixConstante,
  saludCliente,
  planVenta,
  difInventarioPf,
  cumplPlanificacion,
  planConsensuado,
  difInventarioMp,
  ausentismo,
  califProveedores,
  comprasUrgentes,
  inventarioInmovilizado,
  costoFinanciero,
  presupuestoComercial,
  presupuestoProduccion,
  presupuestoLogistica,
  presupuestoAdministracion,
  presupuestoCompras,
  rotacionPersonal,
  presupuestoRrhh,
  avanceSgc,
  facturacionObjetivo,
  demoraLogisticaDespacho,
  cargaM3,
  costoLogistico,
  costoM3,
  capitalListoDespachar,
  participacionKanban,
  stockSinPedido,
  reventaObjetivo,
  clientesActivosMeta,
  saludCartera,
  desvioEntrega,
  auditoria5s3s,
  auditoria5s4s,
  auditoria5sDeposito,
  auditoria5sAlmacen,
  auditoria5sGlobal,
  productividadMo,
  scrap,
  prevVsCorrectivo,
  plazoProduccionSillones,
  plazoProduccionColchones,
  ahorroDesarrollo,
  productosNuevos,
  ncAbiertasProduccion: ncAbiertasDe('produccion'),
  ncAbiertasComercial: ncAbiertasDe('comercial'),
  ncAbiertasLogistica: ncAbiertasDe('logistica'),
  ncAbiertasAdministracion: ncAbiertasDe('administracion'),
  // Resultado de auditoría de calidad = avance del SGC ISO 9001 (mismo cálculo que el indicador de avance SGC)
};
