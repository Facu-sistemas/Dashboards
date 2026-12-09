import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { formatCompactCurrency, formatNumber } from '@/components/gerencia/format';
import { ISC_TARGET, isc, pctDeltaRaw, type MovimientoMes, type Snapshot } from './cartera-clientes-calc';

interface Props {
  snap: Snapshot;
  cutoffStr: string;
  movs: MovimientoMes[];
  periodoActivo: number;
  montoMinimo: number;
}

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const shortMonth = (key: string) => MES_CORTO[Number(key.slice(5, 7)) - 1] ?? key;

function fmtCorte(ds: string): string {
  return `${Number(ds.slice(8, 10))}/${Number(ds.slice(5, 7))}/${ds.slice(0, 4)}`;
}

/** Objetivo principal: crecimiento de clientes activos, medido con el promedio acumulado del año. */
function ActivosHero({ movs, cutoffStr, periodoActivo, montoMinimo }: { movs: MovimientoMes[]; cutoffStr: string; periodoActivo: number; montoMinimo: number }) {
  const actual = movs[movs.length - 1]!.cierre;
  const historicos = movs.slice(0, -1);
  const baseline = historicos.length > 0 ? historicos.reduce((a, b) => a + b.cierre, 0) / historicos.length : actual;
  const target = Math.round(baseline * 1.1);
  const cump = target > 0 ? actual / target : 1;
  const faltan = target - actual;

  const ytd = movs.filter((m) => m.key.startsWith(cutoffStr.slice(0, 4)));
  const promAcum = ytd.length > 0 ? ytd.reduce((a, b) => a + b.cierre, 0) / ytd.length : actual;
  const cumpProm = target > 0 ? promAcum / target : 1;
  const cumpColor = cump >= 1 ? 'text-status-green' : cump >= 0.9 ? 'text-status-yellow' : 'text-status-red';

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-brand-500/40 bg-brand-500/5 p-5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-400">Objetivo principal · crecimiento de clientes activos</p>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <div title={`Clientes que compraron en los últimos ${periodoActivo} días por más de ${formatCompactCurrency(montoMinimo)}, a la fecha de corte (${fmtCorte(cutoffStr)}).`}>
          <p className="text-5xl font-bold leading-none text-slate-100">{formatNumber(actual)}</p>
          <p className="mt-2 text-sm text-slate-400">clientes activos al corte</p>
        </div>
        <div title="Meta = promedio histórico de clientes activos al cierre de cada mes anterior, +10%.">
          <p className="text-3xl font-semibold leading-none text-slate-200">{formatNumber(target)}</p>
          <p className="mt-2 text-sm text-slate-400">meta de clientes activos</p>
        </div>
        <div title="Promedio de los clientes activos al cierre de cada mes del año en curso (el mes actual cuenta con su valor a la fecha de corte).">
          <p className="text-3xl font-semibold leading-none text-slate-200">{formatNumber(Math.round(promAcum))}</p>
          <p className="mt-2 text-sm text-slate-400">promedio acumulado del año</p>
        </div>
      </div>
      <div>
        <div className="mb-2 flex justify-between text-xs text-slate-400">
          <span className={cumpColor}>
            Cumplimiento al corte {(cump * 100).toFixed(0)}% ({formatNumber(actual)} de {formatNumber(target)})
          </span>
          <span>{faltan > 0 ? `faltan ${formatNumber(faltan)}` : 'meta superada'}</span>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(cump * 100, 100)}%` }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">Promedio acumulado vs. meta: {(cumpProm * 100).toFixed(0)}%</p>
      </div>
      <p className="border-t border-slate-800 pt-3 text-xs leading-relaxed text-slate-400">
        <strong className="text-slate-200">Cliente activo</strong> = compró al menos una vez en los últimos {periodoActivo} días por más de {formatCompactCurrency(montoMinimo)}. Ambos valores se cambian en los
        filtros de arriba. El objetivo se evalúa sobre el promedio acumulado del año, para que un mes malo no lo desvíe.
      </p>
    </div>
  );
}

function ApoyoCards({ snap }: { snap: Snapshot }) {
  const iscNow = isc(snap);
  const gap = pctDeltaRaw(iscNow, ISC_TARGET);
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title="Resume en un solo % la calidad de toda la cartera, ponderando a cada cliente por su categoría A/B/C y su estado.">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Indicador de apoyo</p>
        <p className="mt-2 text-sm font-medium text-slate-200">Índice de Salud de la Cartera</p>
        <p className={`mt-1 text-3xl font-semibold ${iscNow >= ISC_TARGET ? 'text-status-green' : 'text-slate-100'}`}>{(iscNow * 100).toFixed(1)}%</p>
        <p className="mt-1 text-xs text-slate-500">
          Meta 80% · {gap.txt} {iscNow >= ISC_TARGET ? '(meta superada)' : 'para llegar'}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">Deja de ser el objetivo principal. Sigue como termómetro de valor (A/B/C) y estado.</p>
      </div>
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Objetivo aparte</p>
        <p className="mt-2 text-sm font-medium text-slate-200">Cumplimiento del plan de venta</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Mide el volumen de unidades. Este tablero cuenta clientes y no mezcla volumen, para que cada objetivo mida una sola cosa.
        </p>
      </div>
    </div>
  );
}

function ActivosPorMesChart({ movs, cutoffStr }: { movs: MovimientoMes[]; cutoffStr: string }) {
  const theme = useChartTheme();
  const year = cutoffStr.slice(0, 4);
  const ytd = movs.filter((m) => m.key.startsWith(year));
  const serie = ytd.length >= 2 ? ytd : movs;

  let acum = 0;
  const data = serie.map((m, i) => {
    acum += m.cierre;
    return { label: shortMonth(m.key), activos: m.cierre, acumulado: Math.round((acum / (i + 1)) * 10) / 10 };
  });

  const historicos = movs.slice(0, -1);
  const baseline = historicos.length > 0 ? historicos.reduce((a, b) => a + b.cierre, 0) / historicos.length : movs[movs.length - 1]!.cierre;
  const target = Math.round(baseline * 1.1);

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <p className="text-sm font-medium text-slate-200">Clientes activos por mes vs. promedio acumulado</p>
      <p className="text-xs text-slate-500">
        {ytd.length >= 2 ? `Año ${year}` : 'Últimos meses'} · cada punto es el cierre del mes (el último, la fecha de corte)
      </p>
      <div className="mt-3">
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
            <XAxis dataKey="label" stroke={theme.axis} fontSize={12} />
            <YAxis stroke={theme.axis} fontSize={12} allowDecimals={false} domain={['auto', 'auto']} />
            <Tooltip
              contentStyle={{ background: theme.tooltipBg, border: `1px solid ${theme.tooltipBorder}`, borderRadius: 8 }}
              labelStyle={{ color: theme.tooltipText }}
              itemStyle={{ color: theme.tooltipText }}
            />
            <Legend />
            <ReferenceLine y={target} stroke={theme.danger} strokeDasharray="5 4" label={{ value: `Meta ${formatNumber(target)}`, position: 'insideTopLeft', fill: theme.danger, fontSize: 11 }} />
            <Line type="monotone" dataKey="activos" name="Activos del mes" stroke={theme.primary} strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
            <Line type="monotone" dataKey="acumulado" name="Promedio acumulado" stroke={theme.warn} strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function CarteraObjetivos({ snap, cutoffStr, movs, periodoActivo, montoMinimo }: Props) {
  if (movs.length === 0) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <p className="text-sm font-medium text-slate-200">Crecimiento de clientes activos</p>
        <p className="mt-2 text-sm text-slate-500">Sin suficiente historial para calcular la serie a esta fecha de corte todavía.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <ActivosHero movs={movs} cutoffStr={cutoffStr} periodoActivo={periodoActivo} montoMinimo={montoMinimo} />
        <ApoyoCards snap={snap} />
      </div>
      <ActivosPorMesChart movs={movs} cutoffStr={cutoffStr} />
    </div>
  );
}
