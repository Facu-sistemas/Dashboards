import { useMemo, useState } from 'react';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import type { FacturacionGerenciaResult } from '@/lib/odoo/facturacion-gerencia';
import GerenciaSyncButton from './GerenciaSyncButton';
import VentasGerenciaKpiCard from './VentasGerenciaKpiCard';
import EvolutivoSemaforo from './EvolutivoSemaforo';
import { fuenteDe } from './fuentes';
import FacturacionMontoChart from './FacturacionMontoChart';
import FacturacionMixChart from './FacturacionMixChart';
import PeriodPicker, { anioActual, queryPorAnio, periodoActual, consensuadoDelPeriodo, idxsForPeriodo } from './PeriodPicker';
import CumplimientoBars from './CumplimientoBars';
import DiasHabilesStrip from './DiasHabilesStrip';
import PrecioUnitarioTable from './PrecioUnitarioTable';
import { EQ_BLO, EQ_COL } from './equivalencias';
import type { PrecioUnitarioVentasResult } from '@/lib/odoo/precio-unitario-ventas';

interface Props {
  dehydratedState?: DehydratedState;
}

const fullMoney = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);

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

function FacturacionPesosInner() {
  const [anio, setAnio] = useState(anioActual);
  // Misma consulta que la pestaña Facturación (unidades y $): se reutiliza la caché.
  const { key, path } = queryPorAnio('facturacion-gerencia', anio);
  const query = useApiQuery<FacturacionGerenciaResult>(key, path);
  const data = query.data;
  const qPrecios = queryPorAnio('precio-unitario-ventas', anio);
  const precios = useApiQuery<PrecioUnitarioVentasResult>(qPrecios.key, qPrecios.path);
  const nMeses = data?.mesesConDatos ?? 12;
  const [periodo, setPeriodo] = useState(periodoActual);
  const idxs = useMemo(() => idxsForPeriodo(periodo, nMeses), [periodo, nMeses]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            {data?.year ?? ''} · $ facturados reales desde Odoo (facturas de cliente posteadas, sin IVA, netas de notas de crédito). Objetivo $ por
            categoría desde la hoja «Facturacion($)» del tablero de gestión de Odoo.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <GerenciaSyncButton />
            <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
          </div>
        </div>
        {data && <PeriodPicker nMeses={nMeses} periodo={periodo} onChange={setPeriodo} anio={anio} onAnioChange={setAnio} />}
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
          const prorr = (m: number[]) => objetivoProrrateado(m, data.diasTranscurridos, data.diasTotal, idxs);
          const totalPesos = { real: sum(data.real.totalPesos, idxs), obj: prorr(data.objetivo.totalPesos) };
          const categorias = [
            { label: 'Sillones $', real: sum(data.real.sillonesPesos, idxs), mensual: data.objetivo.sillonesPesos, anual: data.objetivoTotalAnual.sillonesPesos, serie: data.real.sillonesPesos },
            { label: 'Colchones $', real: sum(data.real.colchonesPesos, idxs), mensual: data.objetivo.colchonesPesos, anual: data.objetivoTotalAnual.colchonesPesos, serie: data.real.colchonesPesos },
            { label: 'Block $', real: sum(data.real.blockPesos, idxs), mensual: data.objetivo.blockPesos, anual: data.objetivoTotalAnual.blockPesos, serie: data.real.blockPesos },
            { label: 'Reventa $', real: sum(data.real.reventaPesos, idxs), mensual: data.objetivo.reventaPesos, anual: data.objetivoTotalAnual.reventaPesos, serie: data.real.reventaPesos },
          ].map((c) => ({ ...c, obj: prorr(c.mensual) }));
          const fletePesos = sum(data.real.fletePesos, idxs);
          // Ticket promedio: mismo cálculo que el del Tablero central (COM-03): $ facturados ÷ unidades equivalentes facturadas.
          const unidadesEq = sum(data.real.sillonesUE, idxs) + sum(data.real.colchonesCant, idxs) / EQ_COL + sum(data.real.block, idxs) / EQ_BLO;
          const ticketPromedio = unidadesEq > 0 ? totalPesos.real / unidadesEq : 0;

          return (
            <>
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
                <VentasGerenciaKpiCard
                  label="Ticket promedio $"
                  tip={`Facturado ÷ unidades equivalentes facturadas, del período elegido: $ facturados sin IVA (neto de notas de crédito) ÷ (sillones en UE + colchones ÷ ${EQ_COL} + block en kg ÷ ${EQ_BLO}). Es el mismo número que el indicador «Ticket promedio» (COM-03) del Tablero central. Abajo, en «Precio unitario promedio de lo vendido», se ve el precio por unidad de cada categoría.`}
                  real={ticketPromedio}
                  objetivoProrrateado={0}
                  format="currency"
                  sinObjetivo
                  nota={`${fullMoney(totalPesos.real)} ÷ ${unidadesEq.toLocaleString('es-AR', { maximumFractionDigits: 1 })} u. equivalentes`}
                />
                {categorias.map((c) => (
                  <VentasGerenciaKpiCard key={c.label} label={c.label} tip={fuenteDe('facturacion', c.label)} real={c.real} objetivoProrrateado={c.obj} format="currency" sinObjetivo={c.obj <= 0} consensuado={consensuadoDelPeriodo(periodo, c.mensual, c.anual)} />
                ))}
                <VentasGerenciaKpiCard label="Flete $" tip={fuenteDe('facturacion', 'Flete $')} real={fletePesos} objetivoProrrateado={0} format="currency" sinObjetivo nota="Facturas: solo las líneas «FLETE CLIENTES». Desde noviembre el flete ya no se factura aparte: va como recargo dentro del precio (tarjeta de al lado)." />
                {precios.data && (
                  <VentasGerenciaKpiCard
                    label="Recargo (flete) $"
                    tip="Recargo de flete por región de los pedidos de venta confirmados del período (todas las categorías): Σ (precio con recargo − precio con descuento) × cantidad. Odoo: sale.order.line, campos price_unit_discount y surcharge_price_unit, por fecha del pedido. Es lo VENDIDO, no lo facturado: va incluido en el precio de cada producto."
                    real={sum(precios.data.recargoPesos, idxs)}
                    objetivoProrrateado={0}
                    format="currency"
                    sinObjetivo
                    nota="De pedidos de venta (no de facturas): flete incluido en el precio de lo vendido."
                  />
                )}
              </div>
              <p className="-mt-3 text-[10px] text-slate-500">
                Objetivo por categoría: hoja «Facturacion($)» del tablero de gestión de Odoo (Reventa, de la fila «Consensuado REVENTA en $» de Gerencia General). El flete no tiene objetivo, por eso muestra solo el real.
              </p>

              <CumplimientoBars
                rows={[
                  ...categorias.map((c) => ({ label: c.label, tip: fuenteDe('facturacion', c.label), pct: pctOf(c.real, c.obj), real: c.real, objetivo: c.obj, format: 'currency' as const, sinObjetivo: c.obj <= 0 })),
                  { label: 'Total $', tip: fuenteDe('facturacion', 'Total facturado $'), pct: pctOf(totalPesos.real, totalPesos.obj), real: totalPesos.real, objetivo: totalPesos.obj, format: 'currency' as const, destacado: true },
                ]}
                nota="Facturación en $ (sin IVA, neta de notas de crédito) · Barra hasta 180% · línea = 100%."
              />

              {precios.data ? (
                <PrecioUnitarioTable data={precios.data} idxs={idxs} />
              ) : precios.isError ? (
                <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudo cargar el precio unitario: {(precios.error as Error).message}</p>
              ) : (
                <div className="h-40 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
              )}

              <div className="flex flex-col gap-4">
                <EvolutivoSemaforo title="Total facturado ($)" tip={fuenteDe('facturacion', 'Total facturado ($)')} year={data.year} real={data.real.totalPesos} objetivo={data.objetivo.totalPesos} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FacturacionMixChart nMeses={nMeses} sillones={data.real.sillonesPesos} colchones={data.real.colchonesPesos} block={data.real.blockPesos} reventa={data.real.reventaPesos} />
                  <FacturacionMontoChart title="Flete ($)" real={data.real.fletePesos} nMeses={nMeses} />
                </div>
                {categorias.map((c) =>
                  c.mensual.some((v) => v > 0) ? (
                    <EvolutivoSemaforo key={c.label} title={c.label.replace(' $', ' ($)')} tip={fuenteDe('facturacion', c.label)} year={data.year} real={c.serie} objetivo={c.mensual} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
                  ) : (
                    <FacturacionMontoChart key={c.label} title={c.label.replace(' $', ' ($)')} real={c.serie} nMeses={nMeses} />
                  )
                )}
              </div>
            </>
          );
        })()
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function FacturacionPesosApp({ dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <FacturacionPesosInner />
    </QueryProvider>
  );
}
