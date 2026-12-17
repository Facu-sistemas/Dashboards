import { getCncData } from '@/lib/odoo/calidad-cnc';
import { getCncParametros } from '@/lib/supabase/cnc-parametros';
import { IMPORTE_MINIMO, PARAMETROS } from '@/components/calidad/calidad-demo-data';
import { fmtNum } from './calculos-comercial';
import { cncDelMes } from './cnc-calculo';
import type { Resolver } from './tipos';

/** Primer mes con el criterio de motivo/nota de la N/C cargado en Odoo (mismo corte que Planta > Calidad (CNC)). */
const DESDE = '2026-10';

/**
 * Costo de la no calidad (% de la facturación), el mismo número de Planta > Calidad (CNC): pérdida de cada nota de crédito que
 * cuenta (% del importe + flete del cliente si la nota lleva flete + horas × valor hora), con los parámetros por nota que se
 * guardan en esa pestaña, ÷ facturación neta del mes. Objetivo del mes: hoja "CNC" del tablero de gestión de Odoo, que está en pesos
 * (fila Empresa): se pasa a % de la facturación neta del mes para compararlo con este valor.
 * El recupero se carga a mano en esa pestaña y no se guarda, así que acá no se descuenta.
 */
function costoDe(dueno?: 'Comercial' | 'Producción' | 'Logística'): Resolver {
  return async ({ mes }) => {
    if (mes < DESDE) return { valor: null, detalle: 'Antes de octubre 2026 las notas de crédito no tienen motivo/nota cargados en Odoo' };
    const [data, guardados] = await Promise.all([getCncData(mes), getCncParametros()]);
    const objetivoPesos = (dueno ? data.objetivos.duenos[dueno] : data.objetivos.empresa)?.[Number(mes.slice(5, 7))];
    const objetivo = objetivoPesos !== undefined && data.facturacionNeta > 0 ? (objetivoPesos / data.facturacionNeta) * 100 : undefined;
    const r = cncDelMes(data, guardados.params, PARAMETROS, IMPORTE_MINIMO, dueno);
    if (!(data.facturacionNeta > 0)) return { valor: null, detalle: 'El mes no tiene facturación neta todavía', objetivo };
    return {
      valor: (r.total / data.facturacionNeta) * 100,
      objetivo,
      // El mismo % del semáforo de la pestaña: objetivo en $ ÷ pérdida.
      secundario:
        objetivoPesos !== undefined && r.total > 0
          ? { etiqueta: 'Cumplimiento', texto: `${Math.round((objetivoPesos / r.total) * 100)}%`, ayuda: `Objetivo $${fmtNum(objetivoPesos)} ÷ pérdida $${fmtNum(r.total)}. Es el porcentaje del semáforo de Planta > Calidad (CNC).` }
          : undefined,
      detalle: `Pérdida de ${r.cuentan} notas de crédito${dueno ? ` de ${dueno}` : ''} que cuentan $${fmtNum(r.total)} ÷ facturación neta $${fmtNum(data.facturacionNeta)}. Mismos parámetros que Planta > Calidad (CNC); sin recupero (no se guarda).${objetivo == null ? ' Sin objetivo del mes en Odoo: se usa el fijo.' : ''}`,
    };
  };
}

export const costoNoCalidad = costoDe();
export const costoNoCalidadComercial = costoDe('Comercial');
export const costoNoCalidadProduccion = costoDe('Producción');
export const costoNoCalidadLogistica = costoDe('Logística');
