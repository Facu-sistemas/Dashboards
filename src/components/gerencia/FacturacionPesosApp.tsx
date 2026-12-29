import { useMemo, useState } from 'react';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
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
import CabeceraPeriodo from './CabeceraPeriodo';
import { resumenCabecera } from './cabecera-calc';
import { anioActual, queryPorAnio, periodoActual, consensuadoDelPeriodo, idxsForPeriodo } from './PeriodPicker';
import CumplimientoBars from './CumplimientoBars';
import DiasHabilesStrip from './DiasHabilesStrip';
import FacturacionCategoriasTable from './FacturacionCategoriasTable';
import { IndiceMixCard, IndiceMixDetalle } from './IndiceMix';
import IndiceMixEvolutivo from './IndiceMixEvolutivo';
import LecturaFacturacion from './LecturaFacturacion';
import { indiceMixDelPeriodo } from '@/lib/tablero-central/resolvers/calculos-comercial';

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

function pctOf(real: number, objetivoProrr: number): number | null {
  return objetivoProrr > 0 ? (real / objetivoProrr) * 100 : null;
}

function FacturacionPesosInner() {
  const [anio, setAnio] = useState(anioActual);
  // Misma consulta que la pestaña Facturación (unidades y $): se reutiliza la caché.
  const { key, path } = queryPorAnio('facturacion-gerencia', anio);
  const query = useApiQuery<FacturacionGerenciaResult>(key, path);
  const data = query.data;
  const nMeses = data?.mesesConDatos ?? 12;
  const [periodo, setPeriodo] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setAnio, setPeriodo);
  const idxs = useMemo(() => idxsForPeriodo(periodo, nMeses), [periodo, nMeses]);

  // Fuente de los datos, medida y sincronización: va debajo de la cabecera (y sola mientras no hay datos).
  const barraInfo = (
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-400">
            {data?.year ?? ''} · $ facturados reales desde Odoo (facturas de cliente posteadas, sin IVA, netas de notas de crédito). Objetivo $ por
            categoría desde la hoja del año («2026», «2027»…) del tablero de gestión de Odoo.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <GerenciaSyncButton />
            <LastUpdated dataUpdatedAt={query.dataUpdatedAt} actualizando={query.isFetching} />
          </div>
        </div>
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
          const prorr = (m: number[]) => objetivoProrrateado(m, data.diasTranscurridos, data.diasTotal, idxs);
          // Total «sin flete» = total facturado menos el recargo de flete (es lo que se compara con el objetivo); el «con flete» se muestra aparte.
          const totalSinFleteSerie = data.real.totalPesosAdm.map((v, i) => v - (data.real.recargoFacturadoPesos[i] ?? 0));
          const totalPesos = { real: sum(totalSinFleteSerie, idxs), obj: prorr(data.objetivo.totalPesos) };
          const totalConFlete = sum(data.real.totalPesosAdm, idxs);
          // «Otros» = Scrap, Materia Prima y Servicios: lo que le falta a las cuatro categorías para llegar al total sin flete.
          const otrosSerie = totalSinFleteSerie.map((v, i) => v - (data.real.sillonesPesosSinRecargo[i] ?? 0) - (data.real.colchonesPesosSinRecargo[i] ?? 0) - (data.real.blockPesosSinRecargo[i] ?? 0) - (data.real.reventaPesosSinRecargo[i] ?? 0));
          const categorias = [
            { label: 'Sillones $', real: sum(data.real.sillonesPesosSinRecargo, idxs), mensual: data.objetivo.sillonesPesos, anual: data.objetivoTotalAnual.sillonesPesos, serie: data.real.sillonesPesosSinRecargo },
            { label: 'Colchones $', real: sum(data.real.colchonesPesosSinRecargo, idxs), mensual: data.objetivo.colchonesPesos, anual: data.objetivoTotalAnual.colchonesPesos, serie: data.real.colchonesPesosSinRecargo },
            { label: 'Block $', real: sum(data.real.blockPesosSinRecargo, idxs), mensual: data.objetivo.blockPesos, anual: data.objetivoTotalAnual.blockPesos, serie: data.real.blockPesosSinRecargo },
            { label: 'Reventa $', real: sum(data.real.reventaPesosSinRecargo, idxs), mensual: data.objetivo.reventaPesos, anual: data.objetivoTotalAnual.reventaPesos, serie: data.real.reventaPesosSinRecargo },
          ].map((c) => ({ ...c, obj: prorr(c.mensual) }));
          // Ticket promedio por categoría: ventas netas (con descuento, sin flete) ÷ unidades; con el flete incluido va en chiquito.
          const ticketDeCategoria = (clave: 'sillones' | 'colchones' | 'block' | 'reventa', unidad: string): string => {
            const c = data.real.categoriasAdm[clave];
            const u = sum(c.unidades, idxs);
            if (u <= 0) return '';
            const plan = sum(data.objetivo.planVenta[clave], idxs);
            const ticketObj = plan > 0 ? sum(data.objetivo[`${clave}Pesos`], idxs) / plan : 0;
            return `Ticket promedio ${fullMoney(sum(c.neto, idxs) / u)} por ${unidad} (con descuento, sin flete)${ticketObj > 0 ? ` · objetivo ${fullMoney(ticketObj)}` : ''} · con el flete incluido: ${fullMoney(sum(c.facturado, idxs) / u)}`;
          };
          const notaTicket: Record<string, string> = {
            'Sillones $': ticketDeCategoria('sillones', 'UE'),
            'Colchones $': ticketDeCategoria('colchones', 'u.'),
            'Block $': ticketDeCategoria('block', 'kg'),
            'Reventa $': ticketDeCategoria('reventa', 'u.'),
          };
          const indiceMix = indiceMixDelPeriodo(data, idxs);
          const otros = sum(otrosSerie, idxs);

          return (
            <>
              <CabeceraPeriodo
                titulo="Facturación $"
                anio={anio}
                onAnioChange={setAnio}
                nMeses={nMeses}
                periodo={periodo}
                onChange={setPeriodo}
                indicador="total facturado sin flete"
                {...resumenCabecera(data, nMeses, idxs, { real: totalSinFleteSerie, objetivo: data.objetivo.totalPesos },
                  categorias.map((c) => ({ label: c.label.replace(' $', ''), real: c.serie, objetivo: c.mensual })),
                )}
              />

              {barraInfo}

              <DiasHabilesStrip diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} idxs={idxs} />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <VentasGerenciaKpiCard
                  label="Total facturado $"
                  tip={fuenteDe('facturacion', 'Total facturado $')}
                  nota="Sin el recargo de flete: Sillones + Colchones + Block + Reventa + otros (Scrap, Materia Prima y Servicios). El total con el flete incluido está en la tarjeta de al lado."
                  real={totalPesos.real}
                  objetivoProrrateado={totalPesos.obj}
                  format="currency"
                  destacado
                  consensuado={consensuadoDelPeriodo(periodo, data.objetivo.totalPesos, data.objetivoTotalAnual.totalPesos)}
                />
                <VentasGerenciaKpiCard
                  label="Total con flete incluido $"
                  tip="Total facturado sin IVA, neto de notas de crédito, con el recargo de flete que va dentro del precio. Es el total sin flete más el Flete (recargo). Es el «Facturación total» del Estado de Resultado de Administración."
                  real={totalConFlete}
                  objetivoProrrateado={0}
                  format="currency"
                  sinObjetivo
                  nota={`Total sin flete ${fullMoney(totalPesos.real)} + flete ${fullMoney(sum(data.real.recargoFacturadoPesos, idxs))}`}
                />
                <IndiceMixCard indice={indiceMix} />
                {categorias.map((c) => (
                  <VentasGerenciaKpiCard key={c.label} label={c.label} tip={tipSinRecargo(c.label)} nota={notaTicket[c.label] || undefined} real={c.real} objetivoProrrateado={c.obj} format="currency" sinObjetivo={c.obj <= 0} consensuado={consensuadoDelPeriodo(periodo, c.mensual, c.anual)} />
                ))}
                <VentasGerenciaKpiCard
                  label="Otros $"
                  tip="Scrap, Materia Prima y Servicios facturados (sin el flete, que va aparte). Es lo que le falta a Sillones + Colchones + Block + Reventa para llegar al Total facturado $ sin flete. En el Estado de Resultado de Administración es la columna «Otros»."
                  real={otros}
                  objetivoProrrateado={0}
                  format="currency"
                  sinObjetivo
                  nota="Sin objetivo. Sillones + Colchones + Block + Reventa + Otros = Total facturado $."
                />
                <VentasGerenciaKpiCard
                  label="Flete (recargo) $"
                  tip="Flete = recargo por región del cliente, que Odoo incluye dentro del precio de cada producto. Criterio de Administración: por línea de factura, recargo = facturado − facturado ÷ (1 + % de la región del cliente), en Sillones (con accesorios), Colchones y Reventa; Block y las bonificaciones no llevan recargo; las notas de crédito restan. Suma además el flete que se facture como producto aparte (FLETE CLIENTES / NC FLETE). Es lo que se resta de las categorías para llegar al total sin flete."
                  real={sum(data.real.recargoFacturadoPesos, idxs)}
                  objetivoProrrateado={0}
                  format="currency"
                  sinObjetivo
                  nota="Facturado: es el recargo que va dentro del precio y se resta de cada categoría."
                />
              </div>
              <p className="-mt-3 text-[10px] text-slate-500">
                Objetivo: hoja del año («2026», «2027»…) del tablero de gestión de Odoo; el del total es la suma de las cuatro categorías. Sillones, Colchones, Block y Reventa van sin el recargo de flete, que se ve aparte en «Flete (recargo)». Ese no tiene objetivo, por eso muestra solo el real.
              </p>

              <CumplimientoBars
                rows={[
                  ...categorias.map((c) => ({ label: c.label, tip: tipSinRecargo(c.label), pct: pctOf(c.real, c.obj), real: c.real, objetivo: c.obj, format: 'currency' as const, sinObjetivo: c.obj <= 0 })),
                  { label: 'Otros $', tip: 'Scrap, Materia Prima y Servicios: no tienen objetivo, pero suman al total.', pct: null, real: otros, objetivo: 0, format: 'currency' as const, sinObjetivo: true },
                  { label: 'Total $', tip: fuenteDe('facturacion', 'Total facturado $'), pct: pctOf(totalPesos.real, totalPesos.obj), real: totalPesos.real, objetivo: totalPesos.obj, format: 'currency' as const, destacado: true },
                ]}
                nota="Facturación en $ (sin IVA, neta de notas de crédito) · Barra hasta 180% · línea = 100%. El total suma las cuatro categorías más «Otros» (que no tiene objetivo); el objetivo del total es la suma de las cuatro categorías, por eso su % queda algo más alto que el de ellas."
              />

              <LecturaFacturacion data={data} idxs={idxs} otros={otros} />

              <IndiceMixDetalle indice={indiceMix} />

              <FacturacionCategoriasTable data={data} idxs={idxs} />

              <div className="flex flex-col gap-4">
                <EvolutivoSemaforo title="Total facturado sin flete ($)" tip={fuenteDe('facturacion', 'Total facturado ($)')} year={data.year} real={totalSinFleteSerie} objetivo={data.objetivo.totalPesos} diasTranscurridos={data.diasTranscurridos} diasTotal={data.diasTotal} nMeses={nMeses} format="currency" />
                <IndiceMixEvolutivo data={data} nMeses={nMeses} year={data.year} />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <FacturacionMixChart nMeses={nMeses} sillones={data.real.sillonesPesosSinRecargo} colchones={data.real.colchonesPesosSinRecargo} block={data.real.blockPesosSinRecargo} reventa={data.real.reventaPesosSinRecargo} otros={otrosSerie} />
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
