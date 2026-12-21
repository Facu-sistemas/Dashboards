import { useState } from 'react';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { addDaysIso } from '@/lib/date';
import LastUpdated from '@/components/shared/LastUpdated';
import SelectorMesAnio from '@/components/shared/SelectorMesAnio';
import PlanProduccionCard from './PlanProduccionCard';
import PlanProduccionTrendChart from './PlanProduccionTrendChart';
import PlanProduccionEvolutivo from './PlanProduccionEvolutivo';
import PlanProduccionAcumuladoTable from './PlanProduccionAcumuladoTable';
import { dateToWeekValue, weekValueToDate } from './isoWeek';
import type { PlanProduccionDailyRow, PlanProduccionGauge, PlanProduccionPeriodKind, PlanProduccionResult } from './types';

interface Props {
  initialPeriodKind: PlanProduccionPeriodKind;
  initialDate: string;
  dehydratedState?: DehydratedState;
}

// Q1–Q4 comparten el período «trimestre»; el trimestre sale del mes elegido. Acumulado = de enero al mes elegido.
const PERIOD_OPTIONS: { value: PlanProduccionPeriodKind; label: string; q?: number }[] = [
  { value: 'day', label: 'Día' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'quarter', label: 'Q1', q: 1 },
  { value: 'quarter', label: 'Q2', q: 2 },
  { value: 'quarter', label: 'Q3', q: 3 },
  { value: 'quarter', label: 'Q4', q: 4 },
  { value: 'ytd', label: 'Acumulado' },
];

const EMPTY_GAUGE: PlanProduccionGauge = { planificado: 0, planificadoAHoy: 0, producido: 0, cerrado: 0, objetivo: 0, planificadoPct: 0, cumplimientoPct: 0, cerradoPct: 0 };
const EMPTY_DIARIA: PlanProduccionDailyRow[] = [];

function PlanProduccionInner({ initialPeriodKind, initialDate }: { initialPeriodKind: PlanProduccionPeriodKind; initialDate: string }) {
  const [periodKind, setPeriodKind] = useState<PlanProduccionPeriodKind>(initialPeriodKind);
  const [date, setDate] = useState<string>(initialDate);

  const query = useApiQuery<PlanProduccionResult>(
    ['plan-produccion', periodKind, date],
    `/api/plan-produccion?${new URLSearchParams({ period: periodKind, date })}`
  );

  const diariaQuery = useApiQuery<PlanProduccionDailyRow[]>(
    ['plan-produccion-diaria', periodKind, date],
    `/api/plan-produccion-diaria?${new URLSearchParams({ period: periodKind, date })}`
  );

  // El acumulado siempre se arma por MES (o por año en la vista Año), nunca
  // por semana: "Día"/"Semana" comparten semana ISO en `diariaQuery` (ver
  // trendBounds en plan-produccion.ts, pensado para el gráfico de
  // tendencia), pero eso hacía que el acumulado se cortara a mitad de mes y
  // pareciera "retroceder" al cambiar de día seleccionado — confirmado con
  // el usuario que es un comportamiento raro. Esta query es independiente
  // del período elegido arriba para evitar justamente eso.
  const acumuladoPeriodKind: PlanProduccionPeriodKind = periodKind === 'year' || periodKind === 'quarter' || periodKind === 'ytd' ? periodKind : 'month';
  const acumuladoMensual = acumuladoPeriodKind !== 'month';
  const acumuladoQuery = useApiQuery<PlanProduccionDailyRow[]>(
    ['plan-produccion-diaria', acumuladoPeriodKind, date, 'mes'],
    `/api/plan-produccion-diaria?${new URLSearchParams(acumuladoMensual ? { period: acumuladoPeriodKind, date, agrupar: 'mes' } : { period: acumuladoPeriodKind, date })}`
  );

  // Hasta qué fecha se corta el acumulado. Para "Día"/"Semana" es la fecha
  // (o el domingo de la semana) que el usuario eligió arriba, no la fecha
  // real de hoy — si no, elegir el día 9 pero ver el acumulado hasta el 19
  // (hoy) confunde: parece que "viaja al futuro" respecto de lo que se
  // seleccionó. Para "Mes"/"Año" no hay un día puntual elegido, así que se
  // usa hoy (acotado solo por si ese mes/año ya terminó o todavía no
  // empezó, que ya lo resuelve el propio filtro `<= cutoff` de la tabla).
  const today = new Date().toISOString().slice(0, 10);
  const candidate = periodKind === 'day' ? date : periodKind === 'week' ? addDaysIso(date, 6) : today;
  const cutoff = candidate < today ? candidate : today;

  // Evolutivo: los últimos 12 meses terminados en el mes elegido, mes contra mes (como en el Tablero central). Solo entran meses con objetivo
  // cargado por Gerencia (hoy desde enero 2026): sin objetivo, Planificado % y Cerrado % no se pueden calcular.
  const anioEv = Number(date.slice(0, 4));
  const mesEv = date.slice(0, 7);
  const evActual = useApiQuery<PlanProduccionDailyRow[]>(
    ['plan-produccion-evolutivo', anioEv],
    `/api/plan-produccion-diaria?${new URLSearchParams({ period: 'year', date: `${anioEv}-01-01` })}`
  );
  // El año anterior solo hace falta si el mes elegido no es diciembre (los 12 meses cruzan de año).
  const evPrevio = useApiQuery<PlanProduccionDailyRow[]>(
    ['plan-produccion-evolutivo', anioEv - 1],
    `/api/plan-produccion-diaria?${new URLSearchParams({ period: 'year', date: `${anioEv - 1}-01-01` })}`,
    { enabled: date.slice(5, 7) !== '12' }
  );
  const evolutivo = [...(evPrevio.data ?? []), ...(evActual.data ?? [])]
    .filter((r) => r.date.slice(0, 7) <= mesEv && (r.living.objetivo > 0 || r.colchones.objetivo > 0))
    .slice(-12);
  const mesEnCurso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);

  const trimestre = Math.ceil(Number(date.slice(5, 7)) / 3);
  const tendenciaMensual = periodKind === 'year' || periodKind === 'ytd';
  const trendTitle =
    periodKind === 'year'
      ? `Tendencia mensual ${date.slice(0, 4)}`
      : periodKind === 'ytd'
        ? `Tendencia mensual acumulada ${date.slice(0, 4)}`
        : periodKind === 'quarter'
          ? `Tendencia diaria Q${trimestre} ${date.slice(0, 4)}`
          : periodKind === 'month'
        ? `Tendencia diaria ${date.slice(0, 7)}`
        : `Tendencia diaria — semana ${dateToWeekValue(date)}`;

  const chartTitle = tendenciaMensual ? trendTitle : `${trendTitle} · solo días laborables`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <span role="group" aria-label="Tipo de período" className="inline-flex overflow-hidden rounded border border-slate-700">
            {PERIOD_OPTIONS.map((o) => {
              const activo = o.q ? periodKind === 'quarter' && trimestre === o.q : periodKind === o.value;
              // Trimestre que todavía no empezó: no hay nada para mostrar.
              const anioDate = Number(date.slice(0, 4));
              const sinEmpezar = !!o.q && anioDate * 12 + o.q * 3 - 2 > new Date().getFullYear() * 12 + new Date().getMonth() + 1;
              return (
                <button
                  key={o.label}
                  type="button"
                  aria-pressed={activo}
                  disabled={sinEmpezar}
                  title={o.q ? `Trimestre ${o.q} de ${anioDate}` : o.value === 'ytd' ? 'De enero hasta el mes elegido' : undefined}
                  onClick={() => {
                    setPeriodKind(o.value);
                    if (o.q) setDate(`${anioDate}-${String(o.q * 3 - 2).padStart(2, '0')}-01`);
                  }}
                  className={`px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`}
                >
                  {o.label}
                </button>
              );
            })}
          </span>

          {periodKind === 'day' && (
            <label className="flex items-center gap-2 text-sm text-slate-400">
              Fecha
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 focus:border-brand-500 focus:outline-none"
              />
            </label>
          )}

          {periodKind === 'week' && (
            <label className="flex items-center gap-2 text-sm text-slate-400">
              Semana
              <input
                type="week"
                value={dateToWeekValue(date)}
                onChange={(e) => setDate(weekValueToDate(e.target.value))}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 focus:border-brand-500 focus:outline-none"
              />
            </label>
          )}

          {(periodKind === 'month' || periodKind === 'quarter' || periodKind === 'ytd') && (
            <SelectorMesAnio
              anio={Number(date.slice(0, 4))}
              mes={Number(date.slice(5, 7))}
              onChange={(y, m) => setDate(`${y}-${String(m).padStart(2, '0')}-01`)}
            />
          )}

          {periodKind === 'year' && <SelectorMesAnio anio={Number(date.slice(0, 4))} onChange={(y) => setDate(`${y}-01-01`)} />}
        </div>

        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {query.isLoading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-40 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
          <div className="h-40 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <PlanProduccionCard title="Living" gauge={query.data?.living ?? EMPTY_GAUGE} unit="UE" periodKind={periodKind} />
          <PlanProduccionCard title="Colchones" gauge={query.data?.colchones ?? EMPTY_GAUGE} unit="u" periodKind={periodKind} />
        </div>
      )}

      {evolutivo.length > 0 ? (
        <PlanProduccionEvolutivo rows={evolutivo} mesElegido={mesEv} mesEnCurso={mesEnCurso} onElegir={(y, m) => setDate(`${y}-${String(m).padStart(2, '0')}-01`)} />
      ) : (evActual.isLoading || (date.slice(5, 7) !== '12' && evPrevio.isLoading)) ? (
        <div className="h-36 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : null}

      {diariaQuery.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudo cargar la tendencia diaria: {(diariaQuery.error as Error).message}
        </p>
      )}

      {diariaQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="h-72 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
          <div className="h-72 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <PlanProduccionTrendChart title={`Living — ${chartTitle}`} rows={diariaQuery.data ?? EMPTY_DIARIA} pick={(r) => r.living} monthly={tendenciaMensual} soloLaborables />
          <PlanProduccionTrendChart title={`Colchones — ${chartTitle}`} rows={diariaQuery.data ?? EMPTY_DIARIA} pick={(r) => r.colchones} monthly={tendenciaMensual} soloLaborables />
        </div>
      )}

      {acumuladoQuery.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudo cargar el acumulado: {(acumuladoQuery.error as Error).message}
        </p>
      )}

      {acumuladoQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="h-56 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
          <div className="h-56 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <PlanProduccionAcumuladoTable title={`Living — acumulado ${acumuladoMensual ? 'mensual' : 'del mes'}`} rows={acumuladoQuery.data ?? EMPTY_DIARIA} pick={(r) => r.living} monthly={acumuladoMensual} unit="UE" cutoff={cutoff} />
          <PlanProduccionAcumuladoTable title={`Colchones — acumulado ${acumuladoMensual ? 'mensual' : 'del mes'}`} rows={acumuladoQuery.data ?? EMPTY_DIARIA} pick={(r) => r.colchones} monthly={acumuladoMensual} unit="u" cutoff={cutoff} />
        </div>
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function PlanProduccionApp({ dehydratedState, initialPeriodKind, initialDate }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <PlanProduccionInner initialPeriodKind={initialPeriodKind} initialDate={initialDate} />
    </QueryProvider>
  );
}
