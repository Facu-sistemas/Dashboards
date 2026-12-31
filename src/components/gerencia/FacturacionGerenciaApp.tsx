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
import { CATEGORIAS_EQ, filasIngresoTicket, ticketsObjetivo, totalEqMensual, reventaSumaAlEq, type PorCategoria } from '@/lib/equivalente-por-monto';
import FacturacionMontoChart from './FacturacionMontoChart';
import CabeceraPeriodo from './CabeceraPeriodo';
import { resumenCabecera } from './cabecera-calc';
import { anioActual, queryPorAnio, periodoActual, consensuadoDelPeriodo, idxsForPeriodo } from './PeriodPicker';
import CumplimientoBars from './CumplimientoBars';
import DiasHabilesStrip from './DiasHabilesStrip';
import MedidaToggle, { seriesPorMedida, principalPorMedida, type Medida } from './MedidaToggle';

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
    /** Por categoría, criterio Administración: unidades (sillones en UE) y facturado sin IVA ni recargo de flete (neto). */
    categoriasAdm: Record<'sillones' | 'colchones' | 'block' | 'reventa', { unidades: number[]; neto: number[] }>;
  };
  objetivo: {
    sillones: number[];
    colchones: number[];
    block: number[];
    totalPesos: number[];
    sillonesPesos: number[];
    colchonesPesos: number[];
    blockPesos: number[];
    reventaPesos: number[];
    planVenta: PorCategoria<number[]>;
  };
  equivalente: { real: number[]; objetivo: number[]; objetivoAnual: number; porCategoria: PorCategoria<number[]> } | null;
  objetivoTotalAnual: { sillones: number; colchones: number; block: number; totalPesos: number };
}

// Total equivalente por monto (ver lib/equivalente-por-monto.ts): facturado $ de cada categoría ÷ ticket objetivo de un sillón.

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

function pctOf(real: number, objetivoProrr: number): number | null {
  return objetivoProrr > 0 ? (real / objetivoProrr) * 100 : null;
}

function FacturacionGerenciaInner() {
  const [anio, setAnio] = useState(anioActual);
  const { key, path } = queryPorAnio('facturacion-gerencia', anio);
  const query = useApiQuery<FacturacionGerenciaResult>(key, path);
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
            {data?.year ?? ''} · unidades y $ reales desde Odoo (facturas de cliente posteadas), objetivo desde el tablero de gestión de
            Odoo.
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
          // El total equivalente no sigue el toggle: se calcula por monto facturado (neto, sin flete) ÷ ticket objetivo de sillón, con las cuatro categorías.
          const pesosObjetivo: PorCategoria<number[]> = { sillones: data.objetivo.sillonesPesos, colchones: data.objetivo.colchonesPesos, block: data.objetivo.blockPesos, reventa: data.objetivo.reventaPesos };
          const ticketObjetivo = Object.fromEntries(CATEGORIAS_EQ.map((c) => [c, ticketsObjetivo(pesosObjetivo[c], data.objetivo.planVenta[c])])) as PorCategoria<number[]>;
          const facturadoNeto = Object.fromEntries(CATEGORIAS_EQ.map((c) => [c, data.real.categoriasAdm[c].neto])) as PorCategoria<number[]>;
          const unidadesAdm = Object.fromEntries(CATEGORIAS_EQ.map((c) => [c, data.real.categoriasAdm[c].unidades])) as PorCategoria<number[]>;
          // Si la planilla tiene la fila «Facturación equivalente Unidades», manda; si no, se sigue calculando por monto.
          const eqOdoo = data.equivalente;
          const conReventa = reventaSumaAlEq(data.year);
          const paraEq = (m: PorCategoria<number[]>) => (conReventa ? m : { ...m, reventa: [] });
          const eqRealMonthly = eqOdoo ? eqOdoo.real : totalEqMensual(paraEq(facturadoNeto), ticketObjetivo.sillones);
          const eqObjMonthly = eqOdoo ? eqOdoo.objetivo : totalEqMensual(paraEq(pesosObjetivo), ticketObjetivo.sillones);
          const totalEq = {
            real: idxs.reduce((a, i) => a + (eqRealMonthly[i] ?? 0), 0),
            obj: objetivoProrrateado(eqObjMonthly, data.diasTranscurridos, data.diasTotal, idxs),
          };
          const eqObjAnual = eqOdoo ? eqOdoo.objetivoAnual : eqObjMonthly.reduce((a, v) => a + v, 0);
          const filasIngreso = filasIngresoTicket({ unidades: unidadesAdm, ingreso: facturadoNeto, ticketObjetivo }, idxs).map((f) =>
            eqOdoo ? { ...f, eq: sum(eqOdoo.porCategoria[f.clave], idxs) } : f.clave === 'reventa' && !conReventa ? { ...f, eq: 0 } : f,
          );
          const ticketSillonPeriodo = idxs.length > 0 ? (ticketObjetivo.sillones[idxs[idxs.length - 1]!] ?? 0) : 0;

          const totalPesos = { real: sum(data.real.totalPesos, idxs), obj: objetivoProrrateado(data.objetivo.totalPesos, data.diasTranscurridos, data.diasTotal, idxs) };
          const sillonesPesos = sum(data.real.sillonesPesos, idxs);
          const colchonesPesos = sum(data.real.colchonesPesos, idxs);
          const blockPesos = sum(data.real.blockPesos, idxs);
          const reventaPesos = sum(data.real.reventaPesos, idxs);
          const fletePesos = sum(data.real.fletePesos, idxs);

          const principal = principalPorMedida(medida, { real: eqRealMonthly, objetivo: eqObjMonthly }, series);

          return (
            <>
              <CabeceraPeriodo
                titulo="Facturación"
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
                ])}
              />

              {barraInfo}

              <DiasHabilesStrip diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} idxs={idxs} />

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
                  consensuado={consensuadoDelPeriodo(periodo, eqObjMonthly, eqObjAnual)}
                />
              </div>

              <CumplimientoBars
                rows={[
                  { label: series.sillones.label, tip: fuenteDe('facturacion', series.sillones.label), pct: pctOf(sillones.real, sillones.obj), real: sillones.real, objetivo: sillones.obj },
                  { label: series.colchones.label, tip: fuenteDe('facturacion', series.colchones.label), pct: pctOf(colchones.real, colchones.obj), real: colchones.real, objetivo: colchones.obj },
                  { label: 'Block kg', tip: fuenteDe('facturacion', 'Block kg'), pct: pctOf(block.real, block.obj), real: block.real, objetivo: block.obj },
                  { label: 'Total equivalente (unid.)', tip: fuenteDe('facturacion', 'Total equivalente (unid.)'), pct: pctOf(totalEq.real, totalEq.obj), real: totalEq.real, objetivo: totalEq.obj, destacado: true },
                ]}
                nota={`Facturación en unidades (facturas de cliente posteadas) · Barra hasta 180% · línea = 100%. ${eqOdoo ? 'Total equivalente = fórmula de «Facturación equivalente Unidades» de la planilla de Odoo.' : NOTA_EQUIVALENCIA}`}
              />

              <IngresoTicketTable
                titulo="Facturado $ y ticket promedio por categoría"
                fuente="Facturado = sin IVA ni recargo de flete, de las facturas de cliente posteadas (criterio de Administración: suma accesorios y resta bonificaciones y notas de crédito)."
                filas={filasIngreso}
                ticketSillon={!eqOdoo && ticketSillonPeriodo > 0 ? ticketSillonPeriodo : null}
                notaEq={eqOdoo ? 'Aporte de cada categoría según la fórmula de «Facturación equivalente Unidades» de la planilla de Odoo.' : undefined}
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
