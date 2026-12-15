import { useMemo, useState } from 'react';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import CarteraControls from './CarteraControls';
import CarteraObjetivos, { type Periodo } from './CarteraObjetivos';
import CarteraGrupoA from './CarteraGrupoA';
import CarteraMovimientos from './CarteraMovimientos';
import CarteraEvolucion from './CarteraEvolucion';
import { Panel } from './CarteraPiezas';
import CarteraClientTable from './CarteraClientTable';
import {
  CONTROLES_DEFAULT,
  compareCutoff,
  compraPuntual,
  computeSnapshot,
  filterRecordsByCompanies,
  groupByClient,
  grupoAPorMes,
  mesesDelPeriodo,
  minMaxDate,
  movimientosDelAnio,
  todayIso,
  type Controles,
} from './cartera-clientes-calc';
import type { CarteraClientesData, CarteraFuente } from '@/lib/odoo/cartera-clientes';
import type { MetasClientesActivos } from '@/lib/odoo/clientes-activos-metas';

interface Props {
  dehydratedState?: DehydratedState;
}

function CarteraClientesInner() {
  const [fuente, setFuente] = useState<CarteraFuente>('pedidos');
  const query = useApiQuery<CarteraClientesData>(['cartera-clientes', fuente], `/api/cartera-clientes?fuente=${fuente}`);
  const metasQuery = useApiQuery<MetasClientesActivos>(['cartera-metas'], '/api/cartera-metas');
  const data = query.data;

  // Empty selection = "unset" (mirrors cutoffStr below) — falls back to every company until the user touches a checkbox.
  const [selectedCompaniesRaw, setSelectedCompanies] = useState<Set<number>>(() => new Set());
  const allCompanyIdxs = useMemo(() => new Set((data?.companies ?? []).map((_, idx) => idx)), [data]);
  const selectedCompanies = selectedCompaniesRaw.size > 0 ? selectedCompaniesRaw : allCompanyIdxs;

  const filteredRecords = useMemo(
    () => filterRecordsByCompanies(data?.records ?? [], selectedCompanies),
    [data, selectedCompanies]
  );
  const { minDate, maxDate } = useMemo(() => minMaxDate(filteredRecords), [filteredRecords]);
  const byClient = useMemo(() => groupByClient(filteredRecords), [filteredRecords]);

  // cutoffStr starts empty — every read below falls back to hoy (Argentina), so an unset control
  // transparently behaves as "today" without a render-time state sync.
  const [controlesRaw, setControles] = useState<Controles>(() => ({ ...CONTROLES_DEFAULT, cutoffStr: '' }));
  const controles: Controles = { ...controlesRaw, cutoffStr: controlesRaw.cutoffStr || todayIso() };

  const compareCutoffStr = compareCutoff(controles.cutoffStr, controles.compareDays);

  const snap = useMemo(
    () => computeSnapshot(byClient, minDate, controles.cutoffStr, controles.periodoActivo, controles.montoMinimo, controles.umbralDormido, controles.paretoMode),
    [byClient, minDate, controles.cutoffStr, controles.periodoActivo, controles.montoMinimo, controles.umbralDormido, controles.paretoMode]
  );
  const snapPrev = useMemo(
    () => computeSnapshot(byClient, minDate, compareCutoffStr, controles.periodoActivo, controles.montoMinimo, controles.umbralDormido, controles.paretoMode),
    [byClient, minDate, compareCutoffStr, controles.periodoActivo, controles.montoMinimo, controles.umbralDormido, controles.paretoMode]
  );
  const puntuales = useMemo(() => compraPuntual(snap, byClient, controles.cutoffStr), [snap, byClient, controles.cutoffStr]);

  // Sin tocar nada, el período es el mes de la fecha de corte; al cambiar la fecha de corte vuelve a seguirla.
  const [periodoRaw, setPeriodo] = useState<Periodo | null>(null);
  const anioCorte = Number(controles.cutoffStr.slice(0, 4));
  const periodo: Periodo = periodoRaw ?? { anio: anioCorte, mes: Number(controles.cutoffStr.slice(5, 7)) - 1, modo: 'mes' };
  const onControles = (c: Controles) => {
    if (c.cutoffStr !== controles.cutoffStr) setPeriodo(null);
    setControles(c);
  };

  // Siempre con ventas de 12 meses: es la definición de cliente A de los objetivos, sin importar la ventana Pareto elegida para la tabla.
  const ctrlMovs: Controles = { ...controles, paretoMode: '12' };
  const movs = useMemo(
    () => movimientosDelAnio(byClient, minDate, ctrlMovs, periodo.anio),
    [byClient, minDate, periodo.anio, controles.cutoffStr, controles.periodoActivo, controles.montoMinimo, controles.umbralDormido]
  );
  const grupoA = useMemo(() => grupoAPorMes(movs, byClient, ctrlMovs), [movs]);
  const meses = mesesDelPeriodo(periodo.modo, periodo.mes).filter((m) => movs.some((x) => x.mes === m));

  const metas = metasQuery.data ?? {};
  // Años con meta cargada, hasta el que viene; siempre está el de la fecha de corte.
  const anios = [...new Set([...Object.keys(metas).map(Number).filter((a) => a <= anioCorte + 1), anioCorte, periodo.anio])].sort((a, b) => a - b);

  // Solo las empresas elegidas que tienen registros.
  const conRegistros = useMemo(() => new Set(filteredRecords.map((r) => r[5])), [filteredRecords]);
  const empresas = (data?.companies ?? []).filter((_, i) => conRegistros.has(i)).map((c) => c.name);
  const fuenteTxt = `Odoo, ${fuente === 'pedidos' ? 'notas de venta' : 'facturas'} de ${empresas.join(' y ') || 'las empresas elegidas'}`;

  const defaults: Controles = { ...CONTROLES_DEFAULT, cutoffStr: todayIso() };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          {filteredRecords.length.toLocaleString('es-AR')} registros · {byClient.size.toLocaleString('es-AR')} clientes históricos
        </p>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {query.isLoading || !data ? (
        <div className="h-24 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <>
          <CarteraControls
            controles={controles}
            onChange={onControles}
            minDate={minDate}
            maxDate={maxDate}
            defaults={defaults}
            companies={data.companies}
            selectedCompanies={selectedCompanies}
            onCompaniesChange={setSelectedCompanies}
            fuente={fuente}
            onFuenteChange={setFuente}
          />

          <CarteraObjetivos
            periodo={periodo}
            onPeriodo={setPeriodo}
            anios={anios}
            meses={meses}
            movs={movs}
            grupoA={grupoA}
            metas={metas[String(periodo.anio)] ?? []}
            metasError={metasQuery.isError}
            fuente={fuenteTxt}
            periodoActivo={controles.periodoActivo}
            montoMinimo={controles.montoMinimo}
          />

          <CarteraMovimientos
            movs={movs}
            byClient={byClient}
            clients={data.clients}
            vendors={data.vendors}
            anio={periodo.anio}
            meses={meses}
            fuente={fuenteTxt}
            periodoActivo={controles.periodoActivo}
            umbralDormido={controles.umbralDormido}
          />

          <CarteraGrupoA
            grupoA={grupoA}
            clients={data.clients}
            vendors={data.vendors}
            anio={periodo.anio}
            meses={meses}
            fuente={fuenteTxt}
            minDate={minDate}
            periodoActivo={controles.periodoActivo}
            umbralDormido={controles.umbralDormido}
          />

          {movs.length > 0 && (
            <Panel
              titulo="Evolución de clientes activos"
              fuente={fuenteTxt}
              periodo={`cada mes de ${periodo.anio}; el mes en curso, a la fecha de corte`}
              logica="compradores: cualquier monto en el mes calendario. Activos: regla de cliente activo al cierre."
            >
              <CarteraEvolucion movs={movs} records={filteredRecords} />
            </Panel>
          )}

          <Panel
            titulo="Cartera de clientes"
            fuente={fuenteTxt}
            periodo="estado a la fecha de corte"
            logica={`detalle por cliente; monto y categoría según la ventana Pareto, órdenes de todo el historial. Movimiento: comparado contra el ${compareCutoffStr.split('-').reverse().join('/')}. Tocá una columna para ordenar.`}
          >
            <div className="mt-4">
              <CarteraClientTable snap={snap} snapPrev={snapPrev} puntuales={puntuales} clients={data.clients} vendors={data.vendors} />
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other Comercial/Gerencia tabs. */
export default function CarteraClientesApp({ dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <CarteraClientesInner />
    </QueryProvider>
  );
}
