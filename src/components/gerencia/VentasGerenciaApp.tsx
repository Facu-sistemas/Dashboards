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
import { NOTA_EQUIVALENCIA } from './equivalencias';
import IngresoTicketTable from './IngresoTicketTable';
import { filasIngresoTicket, totalEqMensual, type PorCategoria } from '@/lib/equivalente-por-monto';
import CabeceraPeriodo from './CabeceraPeriodo';
import { resumenCabecera } from './cabecera-calc';
import { anioActual, queryPorAnio, periodoActual, consensuadoDelPeriodo, idxsForPeriodo } from './PeriodPicker';
import CumplimientoBars from './CumplimientoBars';
import DiasHabilesStrip from './DiasHabilesStrip';
import MedidaToggle, { seriesPorMedida, principalPorMedida, type Medida } from './MedidaToggle';

interface Props {
  dehydratedState?: DehydratedState;
}

interface VentasGerenciaResult {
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
    reventa: number[];
    reventaCant: number[];
    ingresoPesos: PorCategoria<number[]>;
  };
  objetivo: { sillones: number[]; colchones: number[]; block: number[]; reventa: number[]; pesos: PorCategoria<number[]>; ticket: PorCategoria<number[]> };
  objetivoTotalAnual: { sillones: number; colchones: number; block: number; reventa: number };
}

// Total equivalente por monto (ver lib/equivalente-por-monto.ts): ingreso $ de cada categoría ÷ ticket objetivo de un sillón.
// Entran las cuatro categorías, la reventa también.

function sum(arr: number[], idxs: number[]): number {
  return idxs.reduce((a, i) => a + (arr[i] ?? 0), 0);
}

/** Objetivo prorrateado a días hábiles transcurridos, sumado sobre los meses elegidos — mismo cálculo que objProp() en tabla.gs. */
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

/** Objetivo del total equivalente prorrateado a días hábiles: consensuado $ de cada categoría ÷ ticket objetivo de sillón, mes a mes. */
function eqObjetivoProrrateado(eqObjMensual: number[], diasTranscurridos: number[], diasTotal: number[], idxs: number[]): number {
  return objetivoProrrateado(eqObjMensual, diasTranscurridos, diasTotal, idxs);
}

function pctOf(real: number, objetivoProrr: number): number | null {
  return objetivoProrr > 0 ? (real / objetivoProrr) * 100 : null;
}

function VentasGerenciaInner() {
  const [anio, setAnio] = useState(anioActual);
  const { key, path } = queryPorAnio('ventas-gerencia', anio);
  const query = useApiQuery<VentasGerenciaResult>(key, path);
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
            {data?.year ?? ''} · unidades/$ reales desde Odoo (pedidos confirmados), objetivo desde el tablero de gestión de Odoo.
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
          const block = { real: sum(data.real.block, idxs), obj: objetivoProrrateado(data.objetivo.block, data.diasTranscurridos, data.diasTotal, idxs) };
          const reventa = { real: sum(data.real.reventa, idxs), obj: objetivoProrrateado(data.objetivo.reventa, data.diasTranscurridos, data.diasTotal, idxs) };
          // El total equivalente no sigue el toggle: se calcula por monto (ingreso $ ÷ ticket objetivo de sillón), con las cuatro categorías.
          const ticketSillon = data.objetivo.ticket.sillones;
          const eqRealMonthly = totalEqMensual(data.real.ingresoPesos, ticketSillon);
          const eqObjMonthly = totalEqMensual(data.objetivo.pesos, ticketSillon);
          const totalEq = {
            real: idxs.reduce((a, i) => a + (eqRealMonthly[i] ?? 0), 0),
            obj: eqObjetivoProrrateado(eqObjMonthly, data.diasTranscurridos, data.diasTotal, idxs),
          };
          const eqObjAnual = eqObjMonthly.reduce((a, v) => a + v, 0);
          const filasIngreso = filasIngresoTicket(
            {
              unidades: { sillones: data.real.sillonesUE, colchones: data.real.colchonesCant, block: data.real.block, reventa: data.real.reventaCant },
              ingreso: data.real.ingresoPesos,
              ticketObjetivo: data.objetivo.ticket,
            },
            idxs,
          );
          const ticketSillonPeriodo = idxs.length > 0 ? (ticketSillon[idxs[idxs.length - 1]!] ?? 0) : 0;

          const principal = principalPorMedida(medida, { real: eqRealMonthly, objetivo: eqObjMonthly }, series);

          return (
            <>
              <CabeceraPeriodo
                titulo="Ventas"
                anio={anio}
                onAnioChange={setAnio}
                nMeses={nMeses}
                periodo={periodo}
                onChange={setPeriodo}
                indicador={principal.indicador}
                {...resumenCabecera(data, nMeses, idxs, principal, [
                  { label: 'Sillones', real: series.sillones.real, objetivo: series.sillones.objetivo },
                  { label: 'Colchones', real: series.colchones.real, objetivo: series.colchones.objetivo },
                  { label: 'Block', real: data.real.block, objetivo: data.objetivo.block },
                  { label: 'Reventa', real: data.real.reventa, objetivo: data.objetivo.reventa },
                ])}
              />

              {barraInfo}

              <DiasHabilesStrip diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} idxs={idxs} />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[series.sillones, series.colchones].map((s, i) => {
                  const k = i === 0 ? sillones : colchones;
                  return (
                    <VentasGerenciaKpiCard key={s.label} label={s.label} tip={fuenteDe('ventas', s.label)} real={k.real} objetivoProrrateado={k.obj} unidad="u" consensuado={consensuadoDelPeriodo(periodo, s.objetivo, s.objetivoAnual)} />
                  );
                })}
                <VentasGerenciaKpiCard label="Block (kg)" tip={fuenteDe('ventas', "Block (kg)")} real={block.real} objetivoProrrateado={block.obj} unidad="kg" consensuado={consensuadoDelPeriodo(periodo, data.objetivo.block, data.objetivoTotalAnual.block)} />
                <VentasGerenciaKpiCard label="Reventa $" tip={fuenteDe('ventas', "Reventa $")} real={reventa.real} objetivoProrrateado={reventa.obj} format="currency" consensuado={consensuadoDelPeriodo(periodo, data.objetivo.reventa, data.objetivoTotalAnual.reventa)} />
                <VentasGerenciaKpiCard
                  label="Total eq. sillones"
                  real={totalEq.real}
                  objetivoProrrateado={totalEq.obj}
                  unidad="u eq."
                  destacado
                  consensuado={consensuadoDelPeriodo(periodo, eqObjMonthly, eqObjAnual)}
                />
              </div>

              <CumplimientoBars
                rows={[
                  { label: series.sillones.label, tip: fuenteDe('ventas', series.sillones.label), pct: pctOf(sillones.real, sillones.obj), real: sillones.real, objetivo: sillones.obj },
                  { label: series.colchones.label, tip: fuenteDe('ventas', series.colchones.label), pct: pctOf(colchones.real, colchones.obj), real: colchones.real, objetivo: colchones.obj },
                  { label: 'Block kg', tip: fuenteDe('ventas', 'Block kg'), pct: pctOf(block.real, block.obj), real: block.real, objetivo: block.obj },
                  { label: 'Reventa $', tip: fuenteDe('ventas', 'Reventa $'), pct: pctOf(reventa.real, reventa.obj), real: reventa.real, objetivo: reventa.obj, format: 'currency' },
                  { label: 'Total equivalente (unid.)', tip: fuenteDe('ventas', 'Total equivalente (unid.)'), pct: pctOf(totalEq.real, totalEq.obj), real: totalEq.real, objetivo: totalEq.obj, destacado: true },
                ]}
                nota={`Barra hasta 180% · línea = 100%. ${NOTA_EQUIVALENCIA}`}
              />

              <IngresoTicketTable
                titulo="Ingreso $ y ticket promedio por categoría"
                fuente="Ingreso = cantidad × precio unitario con descuento de la nota de venta (pedidos confirmados, sin IVA ni recargo de flete)."
                filas={filasIngreso}
                ticketSillon={ticketSillonPeriodo > 0 ? ticketSillonPeriodo : null}
              />

              <div className="flex flex-col gap-4">
                {[series.sillones, series.colchones].map((s) => (
                  <EvolutivoSemaforo key={s.label} title={s.label} tip={fuenteDe('ventas', s.label)} year={data.year} real={s.real} objetivo={s.objetivo} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} />
                ))}
                <EvolutivoSemaforo title="Block (kg)" tip={fuenteDe('ventas', "Block (kg)")} year={data.year} real={data.real.block} objetivo={data.objetivo.block} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} unidad="kg" />
                <EvolutivoSemaforo title="Reventa ($)" tip={fuenteDe('ventas', "Reventa ($)")} year={data.year} real={data.real.reventa} objetivo={data.objetivo.reventa} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
                <EvolutivoSemaforo title="Total equivalente (sillones)" tip={fuenteDe('ventas', "Total equivalente (sillones)")} year={data.year} real={eqRealMonthly} objetivo={eqObjMonthly} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} />
              </div>
            </>
          );
        })()
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function VentasGerenciaApp({ dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <VentasGerenciaInner />
    </QueryProvider>
  );
}
