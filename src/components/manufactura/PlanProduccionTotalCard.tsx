import type { PlanProduccionGauge } from './types';

const units = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** El mismo objetivo y margen que el indicador en el Tablero central. */
const OBJETIVO = 90;
const ALERTA = OBJETIVO * 0.95;

/** Living + Colchones juntos: es el número de «Planificación vs Real» del Tablero central, con la cuenta a la vista. */
export default function PlanProduccionTotalCard({ living, colchones }: { living: PlanProduccionGauge; colchones: PlanProduccionGauge }) {
  const planificado = living.planificadoAHoy + colchones.planificadoAHoy;
  const cumplido = living.producido + colchones.producido;
  const valor = planificado > 0 ? (cumplido / planificado) * 100 : null;
  const color = valor == null ? 'text-slate-400' : valor >= OBJETIVO ? 'text-status-green' : valor >= ALERTA ? 'text-status-yellow' : 'text-status-red';

  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-slate-800 bg-slate-900 p-4 lg:col-span-2">
      <div title="Cumplido en el día planificado ÷ planificado hasta hoy, sumando Living y Colchones.">
        <p className="text-xs uppercase tracking-wide text-slate-500">Planificación vs Real (total)</p>
        <p className={`text-3xl font-bold tabular-nums ${color}`}>{valor == null ? '—' : `${pct.format(valor)}%`}</p>
        <p className="text-xs text-slate-500">objetivo {OBJETIVO}%</p>
      </div>
      <div className="text-sm text-slate-300">
        <p className="tabular-nums">
          <b className="text-slate-100">{units.format(cumplido)}</b> cumplidas ÷ <b className="text-slate-100">{units.format(planificado)}</b> planificadas hasta hoy
        </p>
        <p className="text-xs tabular-nums text-slate-500">
          Living {units.format(living.producido)} de {units.format(living.planificadoAHoy)} UE · Colchones {units.format(colchones.producido)} de {units.format(colchones.planificadoAHoy)} u
        </p>
      </div>
      <p className="min-w-64 flex-1 text-xs text-slate-500">
        Cruza las órdenes de fabricación de Odoo: la fecha planificada contra la fecha en que se cerraron. Solo cuenta como cumplida la orden cerrada
        <b className="text-slate-400"> el mismo día</b> para el que estaba planificada; si se cierra antes o después, no suma acá. Living va en
        unidades equivalentes y Colchones en unidades.
      </p>
    </div>
  );
}
