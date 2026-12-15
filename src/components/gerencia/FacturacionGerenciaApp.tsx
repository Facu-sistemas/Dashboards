import { useMemo, useState } from 'react';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import GerenciaSyncButton from './GerenciaSyncButton';
import VentasGerenciaKpiCard from './VentasGerenciaKpiCard';
import EvolutivoSemaforo from './EvolutivoSemaforo';
import { fuenteDe } from './fuentes';
import { EQ_BLO, EQ_COL, NOTA_EQUIVALENCIA } from './equivalencias';
import FacturacionMontoChart from './FacturacionMontoChart';
import PeriodPicker, { anioActual, queryPorAnio, periodoActual, consensuadoDelPeriodo, idxsForPeriodo } from './PeriodPicker';
import CumplimientoBars from './CumplimientoBars';
import DiasHabilesStrip from './DiasHabilesStrip';
import MedidaToggle, { seriesPorMedida, type Medida } from './MedidaToggle';

interface Props {
  dehydratedState?: DehydratedState;
}

interface FacturacionGerenciaResult {
  year: number;
  months: string[];
  mesesConDatos: number;
  diasTranscurridos: number[];
  diasTotal: number[];
  real: {
    sillonesUE: number[];
    sillonesCant: number[];
    colchonesUE: number[];
    colchonesCant: number[];
    block: number[];
    sillonesPesos: number[];
    colchonesPesos: number[];
    blockPesos: number[];
    reventaPesos: number[];
    fletePesos: number[];
    totalPesos: number[];
  };
  objetivo: { sillones: number[]; colchones: number[]; block: number[]; totalPesos: number[] };
  objetivoTotalAnual: { sillones: number; colchones: number; block: number; totalPesos: number };
}

// Sillón equivalente: mismo factor que Ventas (ver equivalencias.ts) —
// Facturación comparte esa convención con Ventas, a diferencia de Producción
// (EQ_COL_PROD).

function eqSillones(sillones: number, colchones: number, block: number): number {
  return sillones + colchones / EQ_COL + block / EQ_BLO;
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

function eqObjetivoProrrateado(objetivo: FacturacionGerenciaResult['objetivo'], diasTranscurridos: number[], diasTotal: number[], idxs: number[]): number {
  let total = 0;
  for (const i of idxs) {
    const dt = diasTranscurridos[i] ?? 0;
    const dm = diasTotal[i] ?? 0;
    if (!dm) continue;
    total += eqSillones(objetivo.sillones[i] ?? 0, objetivo.colchones[i] ?? 0, objetivo.block[i] ?? 0) * (dt / dm);
  }
  return total;
}

function pctOf(real: number, objetivoProrr: number): number | null {
  return objetivoProrr > 0 ? (real / objetivoProrr) * 100 : null;
}

function eqSillonesMonthly(sillones: number[], colchones: number[], block: number[]): number[] {
  return sillones.map((_, i) => eqSillones(sillones[i] ?? 0, colchones[i] ?? 0, block[i] ?? 0));
}

function FacturacionGerenciaInner() {
  const [anio, setAnio] = useState(anioActual);
  const { key, path } = queryPorAnio('facturacion-gerencia', anio);
  const query = useApiQuery<FacturacionGerenciaResult>(key, path);
  const data = query.data;
  const nMeses = data?.mesesConDatos ?? 12;
  const [periodo, setPeriodo] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setAnio, setPeriodo);
  const [medida, setMedida] = useState<Medida>('ue');

  const idxs = useMemo(() => idxsForPeriodo(periodo, nMeses), [periodo, nMeses]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            {data?.year ?? ''} · unidades y $ reales desde Odoo (facturas de cliente posteadas), objetivo desde el tablero de gestión de
            Odoo.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <GerenciaSyncButton />
            <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
          </div>
        </div>
        {data && <PeriodPicker nMeses={nMeses} periodo={periodo} onChange={setPeriodo} anio={anio} onAnioChange={setAnio} />}
        {data && <MedidaToggle medida={medida} onChange={setMedida} />}
      </div>

      {data && <DiasHabilesStrip diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} idxs={idxs} />}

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
          const block = { real: sum(data.real.block, idxs), obj: objetivoProrrateado(data.objetivo.block, data.diasTranscurridos, data.diasTotal, idxs) };
          // El total equivalente no sigue el toggle: sillones en UE + colchones en unidades, igual que la planilla de objetivos.
          const totalEq = {
            real: eqSillones(sum(data.real.sillonesUE, idxs), sum(data.real.colchonesCant, idxs), block.real),
            obj: eqObjetivoProrrateado(data.objetivo, data.diasTranscurridos, data.diasTotal, idxs),
          };
          const eqRealMonthly = eqSillonesMonthly(data.real.sillonesUE, data.real.colchonesCant, data.real.block);
          const eqObjMonthly = eqSillonesMonthly(data.objetivo.sillones, data.objetivo.colchones, data.objetivo.block);

          const totalPesos = { real: sum(data.real.totalPesos, idxs), obj: objetivoProrrateado(data.objetivo.totalPesos, data.diasTranscurridos, data.diasTotal, idxs) };
          const sillonesPesos = sum(data.real.sillonesPesos, idxs);
          const colchonesPesos = sum(data.real.colchonesPesos, idxs);
          const blockPesos = sum(data.real.blockPesos, idxs);
          const reventaPesos = sum(data.real.reventaPesos, idxs);
          const fletePesos = sum(data.real.fletePesos, idxs);

          return (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[series.sillones, series.colchones].map((s, i) => {
                  const k = i === 0 ? sillones : colchones;
                  return (
                    <VentasGerenciaKpiCard key={s.label} label={s.label} tip={fuenteDe('facturacion', s.label)} real={k.real} objetivoProrrateado={k.obj} unidad="u" consensuado={consensuadoDelPeriodo(periodo, s.objetivo, s.objetivoAnual)} />
                  );
                })}
                <VentasGerenciaKpiCard label="Block (kg)" tip={fuenteDe('facturacion', "Block (kg)")} real={block.real} objetivoProrrateado={block.obj} unidad="kg" consensuado={consensuadoDelPeriodo(periodo, data.objetivo.block, data.objetivoTotalAnual.block)} />
                <VentasGerenciaKpiCard
                  label="Total eq. sillones"
                  real={totalEq.real}
                  objetivoProrrateado={totalEq.obj}
                  unidad="u eq."
                  destacado
                  consensuado={consensuadoDelPeriodo(periodo, eqObjMonthly, eqSillones(data.objetivoTotalAnual.sillones, data.objetivoTotalAnual.colchones, data.objetivoTotalAnual.block))}
                />
              </div>

              <CumplimientoBars
                rows={[
                  { label: series.sillones.label, tip: fuenteDe('facturacion', series.sillones.label), pct: pctOf(sillones.real, sillones.obj), real: sillones.real, objetivo: sillones.obj },
                  { label: series.colchones.label, tip: fuenteDe('facturacion', series.colchones.label), pct: pctOf(colchones.real, colchones.obj), real: colchones.real, objetivo: colchones.obj },
                  { label: 'Block kg', tip: fuenteDe('facturacion', 'Block kg'), pct: pctOf(block.real, block.obj), real: block.real, objetivo: block.obj },
                  { label: 'Total equivalente (unid.)', tip: fuenteDe('facturacion', 'Total equivalente (unid.)'), pct: pctOf(totalEq.real, totalEq.obj), real: totalEq.real, objetivo: totalEq.obj, destacado: true },
                ]}
                nota={`Facturación en unidades (facturas de cliente posteadas) · Barra hasta 180% · línea = 100%. ${NOTA_EQUIVALENCIA}`}
              />

              <div className="flex flex-col gap-4">
                {[series.sillones, series.colchones].map((s) => (
                  <EvolutivoSemaforo key={s.label} title={s.label} tip={fuenteDe('facturacion', s.label)} year={data.year} real={s.real} objetivo={s.objetivo} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} />
                ))}
                <EvolutivoSemaforo title="Block (kg)" tip={fuenteDe('facturacion', "Block (kg)")} year={data.year} real={data.real.block} objetivo={data.objetivo.block} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} unidad="kg" />
                <EvolutivoSemaforo title="Total equivalente (sillones)" tip={fuenteDe('facturacion', "Total equivalente (sillones)")} year={data.year} real={eqRealMonthly} objetivo={eqObjMonthly} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} />
              </div>

              <div>
                <h3 className="mb-3 border-b border-slate-800 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Facturación en $
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <VentasGerenciaKpiCard
                    label="Total facturado $"
                    tip={fuenteDe('facturacion', 'Total facturado $')}
                    real={totalPesos.real}
                    objetivoProrrateado={totalPesos.obj}
                    format="currency"
                    destacado
                    consensuado={consensuadoDelPeriodo(periodo, data.objetivo.totalPesos, data.objetivoTotalAnual.totalPesos)}
                  />
                  <VentasGerenciaKpiCard label="Sillones $" tip={fuenteDe('facturacion', "Sillones $")} real={sillonesPesos} objetivoProrrateado={0} format="currency" sinObjetivo />
                  <VentasGerenciaKpiCard label="Colchones $" tip={fuenteDe('facturacion', "Colchones $")} real={colchonesPesos} objetivoProrrateado={0} format="currency" sinObjetivo />
                  <VentasGerenciaKpiCard label="Block $" tip={fuenteDe('facturacion', "Block $")} real={blockPesos} objetivoProrrateado={0} format="currency" sinObjetivo />
                  <VentasGerenciaKpiCard label="Reventa $" tip={fuenteDe('facturacion', "Reventa $")} real={reventaPesos} objetivoProrrateado={0} format="currency" sinObjetivo />
                  <VentasGerenciaKpiCard label="Flete $" tip={fuenteDe('facturacion', "Flete $")} real={fletePesos} objetivoProrrateado={0} format="currency" sinObjetivo />
                </div>
                <p className="mt-3 text-[10px] text-slate-500">
                  El objetivo del total es la suma de las categorías de la hoja del año («2026», «2027»…) del tablero de gestión de Odoo. El
                  cumplimiento de cada categoría, sin el recargo de flete, se ve en la pestaña Facturación ($).
                </p>
              </div>

              <div className="flex flex-col gap-4">
                <EvolutivoSemaforo title="Total facturado ($)" tip={fuenteDe('facturacion', "Total facturado ($)")} year={data.year} real={data.real.totalPesos} objetivo={data.objetivo.totalPesos} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FacturacionMontoChart title="Sillones ($)" real={data.real.sillonesPesos} nMeses={nMeses} />
                  <FacturacionMontoChart title="Colchones ($)" real={data.real.colchonesPesos} nMeses={nMeses} />
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FacturacionMontoChart title="Block ($)" real={data.real.blockPesos} nMeses={nMeses} />
                  <FacturacionMontoChart title="Reventa ($)" real={data.real.reventaPesos} nMeses={nMeses} />
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FacturacionMontoChart title="Flete ($)" real={data.real.fletePesos} nMeses={nMeses} />
                </div>
              </div>
            </>
          );
        })()
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function FacturacionGerenciaApp({ dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <FacturacionGerenciaInner />
    </QueryProvider>
  );
}
