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

const NOTA_SIN_RECARGO =
  'Criterio de Administración (Estado de Resultado): cada categoría va SIN el recargo de flete. Neto = facturado ÷ (1 + % de la región del cliente); el recargo se muestra aparte en «Flete (recargo)». Sillones suma accesorios y resta bonificaciones (incluidas las N/C por acuerdo comercial), Colchones resta bonificaciones, y Block no lleva recargo. Si el objetivo consensuado se armó con el recargo incluido, el % de cumplimiento queda un poco más bajo.';
const tipSinRecargo = (label: string) => `${fuenteDe('facturacion', label) ?? ''}

${NOTA_SIN_RECARGO}`;

type FilaUnidades = { label: string; unidades: number; unidad: string; fisicas?: number; neto: number; tip: string };

/** Unidades facturadas por categoría, mismo criterio que Estado de Resultado (Administración): unidades, ticket promedio y ventas netas de recargo. */
function UnidadesPorCategoria({ filas }: { filas: FilaUnidades[] }) {
  const nf = (v: number) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3">
      <h3 className="mb-1 text-sm font-semibold text-slate-200">Unidades facturadas por categoría</h3>
      <p className="mb-2 text-xs text-slate-500">Ticket promedio = ventas netas (sin recargo) ÷ unidades. Sillones va en unidades equivalentes (UE).</p>
      <div className="overflow-auto rounded border border-slate-800 bg-slate-950/40">
        <table className="w-full min-w-[520px] text-xs">
          <thead className="bg-slate-900">
            <tr className="text-left text-[10px] uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 font-medium">Categoría</th>
              <th className="px-3 py-2 text-right font-medium">Unidades</th>
              <th className="px-3 py-2 text-right font-medium">Ticket promedio</th>
              <th className="px-3 py-2 text-right font-medium">Ventas netas (sin recargo)</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.label} className="border-t border-slate-800/60" title={f.tip}>
                <td className="px-3 py-1.5 text-slate-200">{f.label}</td>
                <td className="px-3 py-1.5 text-right text-slate-300">
                  {nf(f.unidades)} <span className="text-slate-500">{f.unidad}</span>
                  {f.fisicas !== undefined && <span className="ml-1 text-[10px] text-slate-500">({nf(f.fisicas)} físicas)</span>}
                </td>
                <td className="px-3 py-1.5 text-right text-slate-300">{f.unidades > 0 ? fullMoney(f.neto / f.unidades) : '—'}</td>
                <td className="px-3 py-1.5 text-right text-slate-300">{fullMoney(f.neto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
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
          const totalPesos = { real: sum(data.real.totalPesosAdm, idxs), obj: prorr(data.objetivo.totalPesos) };
          const categorias = [
            { label: 'Sillones $', real: sum(data.real.sillonesPesosSinRecargo, idxs), mensual: data.objetivo.sillonesPesos, anual: data.objetivoTotalAnual.sillonesPesos, serie: data.real.sillonesPesosSinRecargo },
            { label: 'Colchones $', real: sum(data.real.colchonesPesosSinRecargo, idxs), mensual: data.objetivo.colchonesPesos, anual: data.objetivoTotalAnual.colchonesPesos, serie: data.real.colchonesPesosSinRecargo },
            { label: 'Block $', real: sum(data.real.blockPesosSinRecargo, idxs), mensual: data.objetivo.blockPesos, anual: data.objetivoTotalAnual.blockPesos, serie: data.real.blockPesosSinRecargo },
            { label: 'Reventa $', real: sum(data.real.reventaPesosSinRecargo, idxs), mensual: data.objetivo.reventaPesos, anual: data.objetivoTotalAnual.reventaPesos, serie: data.real.reventaPesosSinRecargo },
          ].map((c) => ({ ...c, obj: prorr(c.mensual) }));
          // Ticket promedio: mismo cálculo que el del Tablero central (COM-03): $ facturados ÷ unidades equivalentes facturadas.
          const unidadesEq = sum(data.real.sillonesUE, idxs) + sum(data.real.colchonesCant, idxs) / EQ_COL + sum(data.real.block, idxs) / EQ_BLO;
          const ticketPromedio = unidadesEq > 0 ? totalPesos.real / unidadesEq : 0;

          return (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <VentasGerenciaKpiCard
                  label="Total facturado $"
                  tip={fuenteDe('facturacion', 'Total facturado $')}
                  nota="Incluye el recargo de flete (Sillones + Colchones + Block + Reventa + Flete + otros)."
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
                  <VentasGerenciaKpiCard key={c.label} label={c.label} tip={tipSinRecargo(c.label)} real={c.real} objetivoProrrateado={c.obj} format="currency" sinObjetivo={c.obj <= 0} consensuado={consensuadoDelPeriodo(periodo, c.mensual, c.anual)} />
                ))}
                <VentasGerenciaKpiCard
                  label="Flete (recargo) $"
                  tip="Flete = recargo por región del cliente, que Odoo incluye dentro del precio de cada producto. Es la suma, por línea de factura vinculada a su pedido, de (precio con recargo − precio con descuento) × cantidad facturada, en Sillones, Colchones, Block y Reventa; las notas de crédito restan. Odoo: account.move.line con sale.order.line (surcharge_price_unit y price_unit_discount). Es lo que se resta de las categorías. Antes se facturaba aparte como «FLETE CLIENTES» (último movimiento en octubre)."
                  real={sum(data.real.recargoFacturadoPesos, idxs)}
                  objetivoProrrateado={0}
                  format="currency"
                  sinObjetivo
                  nota="Facturado: es el recargo que va dentro del precio y se resta de cada categoría."
                />
              </div>
              <p className="-mt-3 text-[10px] text-slate-500">
                Objetivo por categoría: hoja «Facturacion($)» del tablero de gestión de Odoo (Reventa, de la fila «Consensuado REVENTA en $» de Gerencia General). Sillones, Colchones, Block y Reventa van sin el recargo de flete, que se ve aparte en «Flete (recargo)». Ese no tiene objetivo, por eso muestra solo el real.
              </p>

              <CumplimientoBars
                rows={[
                  ...categorias.map((c) => ({ label: c.label, tip: tipSinRecargo(c.label), pct: pctOf(c.real, c.obj), real: c.real, objetivo: c.obj, format: 'currency' as const, sinObjetivo: c.obj <= 0 })),
                  { label: 'Total $', tip: fuenteDe('facturacion', 'Total facturado $'), pct: pctOf(totalPesos.real, totalPesos.obj), real: totalPesos.real, objetivo: totalPesos.obj, format: 'currency' as const, destacado: true },
                ]}
                nota="Facturación en $ (sin IVA, neta de notas de crédito) · Barra hasta 180% · línea = 100%."
              />

              <UnidadesPorCategoria
                filas={(() => {
                  const u = data.real.unidadesAdm;
                  return [
                    { label: 'Sillones (Living)', unidades: sum(u.sillonesUE, idxs), unidad: 'UE', fisicas: sum(u.sillonesFisicas, idxs), neto: categorias[0]!.real, tip: 'Unidades equivalentes (UE): cada sillón pesa según su modelo (campo «equivalente de producción» del producto). Incluye accesorios y bonificaciones. Entre paréntesis, la cantidad física facturada (accesorios y bonificaciones incluidos).' },
                    { label: 'Colchones', unidades: sum(u.colchones, idxs), unidad: 'u.', neto: categorias[1]!.real, tip: 'Colchones facturados (cantidad de las líneas de factura), restando las bonificaciones y notas de crédito.' },
                    { label: 'Block', unidades: sum(u.block, idxs), unidad: 'kg', neto: categorias[2]!.real, tip: 'Kilos de block de espuma facturados (cantidad de las líneas de factura).' },
                    { label: 'Reventa', unidades: sum(u.reventa, idxs), unidad: 'u.', neto: categorias[3]!.real, tip: 'Unidades de reventa facturadas (almohadas, mesas, sillones de reventa).' },
                  ];
                })()}
              />

              {precios.data ? (
                <PrecioUnitarioTable data={precios.data} idxs={idxs} />
              ) : precios.isError ? (
                <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudo cargar el precio unitario: {(precios.error as Error).message}</p>
              ) : (
                <div className="h-40 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
              )}

              <div className="flex flex-col gap-4">
                <EvolutivoSemaforo title="Total facturado ($)" tip={fuenteDe('facturacion', 'Total facturado ($)')} year={data.year} real={data.real.totalPesosAdm} objetivo={data.objetivo.totalPesos} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FacturacionMixChart nMeses={nMeses} sillones={data.real.sillonesPesos} colchones={data.real.colchonesPesos} block={data.real.blockPesos} reventa={data.real.reventaPesos} />
                  <FacturacionMontoChart title="Flete / recargo ($)" real={data.real.recargoFacturadoPesos} nMeses={nMeses} />
                </div>
                {categorias.map((c) =>
                  c.mensual.some((v) => v > 0) ? (
                    <EvolutivoSemaforo key={c.label} title={c.label.replace(' $', ' ($)')} tip={tipSinRecargo(c.label)} year={data.year} real={c.serie} objetivo={c.mensual} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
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
