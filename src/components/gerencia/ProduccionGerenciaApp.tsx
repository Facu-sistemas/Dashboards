import { useMemo, useState } from 'react';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import ResumenIndicador from '@/components/shared/ResumenIndicador';
import GerenciaSyncButton from './GerenciaSyncButton';
import VentasGerenciaKpiCard from './VentasGerenciaKpiCard';
import EvolutivoSemaforo from './EvolutivoSemaforo';
import { fuenteDe } from './fuentes';
import { EQ_COL_PROD } from './equivalencias';
import CabeceraPeriodo from './CabeceraPeriodo';
import { resumenCabecera } from './cabecera-calc';
import { anioActual, queryPorAnio, periodoActual, consensuadoDelPeriodo, idxsForPeriodo } from './PeriodPicker';
import CumplimientoBars from './CumplimientoBars';
import DiasHabilesStrip from './DiasHabilesStrip';
import MedidaToggle, { seriesPorMedida, principalPorMedida, type Medida } from './MedidaToggle';

interface Props {
  dehydratedState?: DehydratedState;
}

interface ProduccionGerenciaResult {
  year: number;
  months: string[];
  mesesConDatos: number;
  diasTranscurridos: number[];
  diasTotal: number[];
  real: { sillonesUE: number[]; sillonesCant: number[]; colchonesUE: number[]; colchonesCant: number[] };
  objetivo: { sillones: number[]; colchones: number[] };
  objetivoTotalAnual: { sillones: number; colchones: number };
}

// Producción usa una relación colchón/sillón distinta de Ventas/Facturación
// (1 sillón = 10 colchones, no 3) — misma convención que el tablero
// original (public/data/index.html, EQ_COL_PROD), surge de las propias
// filas "Consensuado equivalente Unidades" de la planilla de objetivos.

function eqSillones(sillones: number, colchones: number): number {
  return sillones + colchones / EQ_COL_PROD;
}

function sum(arr: number[], idxs: number[]): number {
  return idxs.reduce((a, i) => a + (arr[i] ?? 0), 0);
}

function objetivoProrrateado(objetivoMensual: number[], diasTranscurridos: number[], diasTotal: number[], idxs: number[]): number {
  let total = 0;
  for (const i of idxs) {
    const dt = diasTranscurridos[i] ?? 0;
    const dm = diasTotal[i] ?? 0;
    if (!dm) continue;
    total += (objetivoMensual[i] ?? 0) * (dt / dm);
  }
  return total;
}

function eqObjetivoProrrateado(objetivo: ProduccionGerenciaResult['objetivo'], diasTranscurridos: number[], diasTotal: number[], idxs: number[]): number {
  let total = 0;
  for (const i of idxs) {
    const dt = diasTranscurridos[i] ?? 0;
    const dm = diasTotal[i] ?? 0;
    if (!dm) continue;
    total += eqSillones(objetivo.sillones[i] ?? 0, objetivo.colchones[i] ?? 0) * (dt / dm);
  }
  return total;
}

function pctOf(real: number, objetivoProrr: number): number | null {
  return objetivoProrr > 0 ? (real / objetivoProrr) * 100 : null;
}

function eqSillonesMonthly(sillones: number[], colchones: number[]): number[] {
  return sillones.map((_, i) => eqSillones(sillones[i] ?? 0, colchones[i] ?? 0));
}

const unidades = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

function ProduccionGerenciaInner() {
  const [anio, setAnio] = useState(anioActual);
  const { key, path } = queryPorAnio('produccion-gerencia', anio);
  const query = useApiQuery<ProduccionGerenciaResult>(key, path);
  const data = query.data;
  const nMeses = data?.mesesConDatos ?? 12;
  const [periodo, setPeriodo] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setAnio, setPeriodo);
  const [medida, setMedida] = useState<Medida>('completo');

  const idxs = useMemo(() => idxsForPeriodo(periodo, nMeses), [periodo, nMeses]);

  // Fuente de los datos, medida y sincronización: va debajo de la cabecera (y sola mientras no hay datos).
  const barraInfo = (
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            {data?.year ?? ''} · unidades reales terminadas en planta (Odoo, mrp.production), objetivo desde el tablero de gestión de Odoo.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <GerenciaSyncButton />
            <LastUpdated dataUpdatedAt={query.dataUpdatedAt} actualizando={query.isFetching} />
          </div>
        </div>
        {data && <MedidaToggle medida={medida} onChange={setMedida} />}
      </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {!data && barraInfo}

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {query.isLoading || !data ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        (() => {
          const series = seriesPorMedida(medida, data.real, data.objetivo, data.objetivoTotalAnual);
          const kpi = (s: typeof series.sillones) => ({
            real: sum(s.real, idxs),
            obj: objetivoProrrateado(s.objetivo, data.diasTranscurridos, data.diasTotal, idxs),
          });
          const sillones = kpi(series.sillones);
          const colchones = kpi(series.colchones);
          // El total equivalente no sigue el toggle: sillones en UE + colchones en unidades, igual que la planilla de objetivos.
          const totalEq = {
            real: eqSillones(sum(data.real.sillonesUE, idxs), sum(data.real.colchonesCant, idxs)),
            obj: eqObjetivoProrrateado(data.objetivo, data.diasTranscurridos, data.diasTotal, idxs),
          };
          const eqRealMonthly = eqSillonesMonthly(data.real.sillonesUE, data.real.colchonesCant);
          const eqObjMonthly = eqSillonesMonthly(data.objetivo.sillones, data.objetivo.colchones);

          const principal = principalPorMedida(medida, { real: eqRealMonthly, objetivo: eqObjMonthly }, series);

          return (
            <>
              <CabeceraPeriodo
                titulo="Producción"
                anio={anio}
                onAnioChange={setAnio}
                nMeses={nMeses}
                periodo={periodo}
                onChange={setPeriodo}
                indicador={principal.indicador}
                {...resumenCabecera(data, nMeses, idxs, principal, [
                  { label: 'Sillones', real: series.sillones.real, objetivo: series.sillones.objetivo },
                  { label: 'Colchones', real: series.colchones.real, objetivo: series.colchones.objetivo },
                ])}
              />

              {barraInfo}

              <ResumenIndicador
                titulo="Consensuado vs Real"
                tip="Unidades equivalentes terminadas ÷ plan consensuado del período prorrateado a días hábiles transcurridos."
                real={totalEq.real}
                base={totalEq.obj}
                objetivo={95}
                cuenta={
                  <>
                    <p className="tabular-nums">
                      <b className="text-slate-100">{unidades.format(totalEq.real)}</b> producidas ÷ <b className="text-slate-100">{unidades.format(totalEq.obj)}</b> del plan, en u equivalentes
                    </p>
                    <p className="text-xs tabular-nums text-slate-500">
                      Real: sillones {unidades.format(sum(data.real.sillonesUE, idxs))} UE + colchones {unidades.format(sum(data.real.colchonesCant, idxs))} u ÷ {EQ_COL_PROD}
                    </p>
                  </>
                }
              >
                Cruza las órdenes de fabricación terminadas en Odoo (lo real) contra el plan consensuado del tablero de gestión de Odoo (lo
                objetivo). Si el mes está en curso, el plan se toma solo por los días hábiles que ya pasaron. Cada {EQ_COL_PROD} colchones equivalen a
                un sillón. Es el mismo número que la tarjeta «Total eq. sillones» de abajo.
              </ResumenIndicador>

              <DiasHabilesStrip diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} idxs={idxs} />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[series.sillones, series.colchones].map((s, i) => {
                  const k = i === 0 ? sillones : colchones;
                  return (
                    <VentasGerenciaKpiCard key={s.label} label={s.label} tip={fuenteDe('produccion', s.label)} real={k.real} objetivoProrrateado={k.obj} unidad="u" consensuado={consensuadoDelPeriodo(periodo, s.objetivo, s.objetivoAnual)} />
                  );
                })}
                <VentasGerenciaKpiCard
                  label="Total eq. sillones"
                  real={totalEq.real}
                  objetivoProrrateado={totalEq.obj}
                  unidad="u eq."
                  destacado
                  consensuado={consensuadoDelPeriodo(periodo, eqObjMonthly, eqSillones(data.objetivoTotalAnual.sillones, data.objetivoTotalAnual.colchones))}
                />
              </div>

              <CumplimientoBars
                rows={[
                  { label: series.sillones.label, tip: fuenteDe('produccion', series.sillones.label), pct: pctOf(sillones.real, sillones.obj), real: sillones.real, objetivo: sillones.obj },
                  { label: series.colchones.label, tip: fuenteDe('produccion', series.colchones.label), pct: pctOf(colchones.real, colchones.obj), real: colchones.real, objetivo: colchones.obj },
                  { label: 'Total equivalente (unid.)', tip: fuenteDe('produccion', 'Total equivalente (unid.)'), pct: pctOf(totalEq.real, totalEq.obj), real: totalEq.real, objetivo: totalEq.obj, destacado: true },
                ]}
                nota="Barra hasta 180% · línea = 100% · Total equivalente = sillones + colchones/10."
              />

              <div className="flex flex-col gap-4">
                {[series.sillones, series.colchones].map((s) => (
                  <EvolutivoSemaforo key={s.label} title={s.label} tip={fuenteDe('produccion', s.label)} year={data.year} real={s.real} objetivo={s.objetivo} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} />
                ))}
                <EvolutivoSemaforo title="Total equivalente (sillones)" tip={fuenteDe('produccion', "Total equivalente (sillones)")} year={data.year} real={eqRealMonthly} objetivo={eqObjMonthly} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} />
              </div>
            </>
          );
        })()
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function ProduccionGerenciaApp({ dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <ProduccionGerenciaInner />
    </QueryProvider>
  );
}
