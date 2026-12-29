import ResumenIndicador from '@/components/shared/ResumenIndicador';
import type { PlanProduccionGauge } from './types';

const units = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

/** Living + Colchones juntos: es el número de «Planificación vs Real» del Tablero central, con la cuenta a la vista. */
export default function PlanProduccionTotalCard({ living, colchones }: { living: PlanProduccionGauge; colchones: PlanProduccionGauge }) {
  const planificado = living.planificadoAHoy + colchones.planificadoAHoy;
  const cumplido = living.producido + colchones.producido;

  return (
    <ResumenIndicador
      className="lg:col-span-2"
      titulo="Planificación vs Real (total)"
      tip="Cumplido en el día planificado ÷ planificado hasta hoy, sumando Living y Colchones."
      real={cumplido}
      base={planificado}
      objetivo={90}
      cuenta={
        <>
          <p className="tabular-nums">
            <b className="text-slate-100">{units.format(cumplido)}</b> cumplidas ÷ <b className="text-slate-100">{units.format(planificado)}</b> planificadas hasta hoy
          </p>
          <p className="text-xs tabular-nums text-slate-500">
            Living {units.format(living.producido)} de {units.format(living.planificadoAHoy)} UE · Colchones {units.format(colchones.producido)} de {units.format(colchones.planificadoAHoy)} u
          </p>
        </>
      }
    >
      Cruza las órdenes de fabricación de Odoo: la fecha planificada contra la fecha en que se cerraron. Solo cuenta como cumplida la orden cerrada
      <b className="text-slate-400"> el mismo día</b> para el que estaba planificada; si se cierra antes o después, no suma acá. Living va en unidades
      equivalentes y Colchones en unidades.
    </ResumenIndicador>
  );
}
