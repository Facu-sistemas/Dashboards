import { useMemo, useState } from 'react';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { formatCompactCurrency } from '@/components/gerencia/format';
import { dayLabel, monthLabel } from './month-label';
import { Objetivo } from '@/components/finanzas/objetivos-ui';
import type { DocumentoExport } from '@/components/finanzas/exportar-objetivo';
import { formatExactCurrency } from './amount-format';
import CreditoChequesTable, { type CreditoSortBy } from './CreditoChequesTable';
import CreditoChequesChart from './CreditoChequesChart';
import type { CreditoClientesData } from '@/lib/odoo/credito-clientes';

interface Props {
  dehydratedState?: DehydratedState;
}

/**
 * Las 5 cards comparten un solo estado de exacto/compacto (controlado desde
 * el padre) — click en cualquiera las alterna a todas juntas, no una por una.
 */
function KpiCard({
  label,
  value,
  highlight,
  exact,
  onToggle,
}: {
  label: string;
  value: number;
  highlight?: boolean;
  exact: boolean;
  onToggle: () => void;
}) {
  const display = exact ? formatExactCurrency(value) : formatCompactCurrency(value);
  return (
    <button
      type="button"
      onClick={onToggle}
      title={exact ? 'Click para volver a montos compactos' : 'Click para ver montos exactos'}
      className={`cursor-pointer rounded-lg border p-4 text-left transition-colors hover:bg-slate-800/60 ${highlight ? 'border-brand-500/40 bg-brand-500/5' : 'border-slate-800 bg-slate-900'}`}
    >
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${highlight ? 'text-brand-400' : 'text-slate-100'}`}>{display}</p>
    </button>
  );
}

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

function CreditoChequesInner() {
  const [sortBy, setSortBy] = useState<CreditoSortBy>('totalCredito');
  const [selectedPartnerId, setSelectedPartnerId] = useState<number | null>(null);
  const [exactKpis, setExactKpis] = useState(false);
  const toggleExactKpis = () => setExactKpis((v) => !v);

  const query = useApiQuery<CreditoClientesData>(['credito-clientes'], '/api/credito-clientes');
  const data = query.data;

  const selectedClient = useMemo(
    () => data?.clientes.find((c) => c.partnerId === selectedPartnerId) ?? null,
    [data, selectedPartnerId]
  );

  const chartData = selectedPartnerId !== null ? data?.chequesPorMesPorCliente[selectedPartnerId] ?? [] : data?.chequesPorMes ?? [];

  const exportar = (): DocumentoExport => {
    if (!data) throw new Error('Los datos todavía no cargaron.');
    const t = data.totales;
    return {
      archivo: 'credito-y-cheques',
      titulo: 'Crédito y Cheques',
      subtitulo: `Datos de Odoo · cheques desde ${dayLabel(data.asOf)} en adelante`,
      resumen: [
        ['Total por Cobrar', `$${n0.format(t.totalPorCobrar)}`],
        ['Cheques Activos', `$${n0.format(t.totalChequesActivos)}`],
        ['Pedidos Pendientes', `$${n0.format(t.pedidosPendientes)}`],
        ['Total Crédito', `$${n0.format(t.totalCredito)}`],
        ['Límite de Crédito', `$${n0.format(t.limiteCredito)}`],
      ],
      tablas: [
        {
          nombre: 'Clientes',
          columnas: [
            { titulo: 'Cliente' },
            { titulo: 'Por cobrar', formato: 'pesos' },
            { titulo: 'Cheques activos', formato: 'pesos' },
            { titulo: 'Pedidos pendientes', formato: 'pesos' },
            { titulo: 'Total crédito', formato: 'pesos' },
            { titulo: 'Límite de crédito', formato: 'pesos' },
          ],
          filas: data.clientes.map((c) => [c.partnerName, c.totalPorCobrar, c.totalChequesActivos, c.pedidosPendientes, c.totalCredito, c.limiteCredito]),
        },
        {
          nombre: selectedClient ? `Cheques por mes — ${selectedClient.partnerName}` : 'Cheques por mes — todos los clientes',
          columnas: [{ titulo: 'Mes' }, { titulo: 'Monto', formato: 'pesos' }],
          filas: chartData.map((m) => [monthLabel(m.month), m.monto]),
        },
      ],
    };
  };

  return (
    <Objetivo
      numero="Crédito y Cheques"
      titulo="Crédito otorgado y cheques en cartera"
      subtitulo="Lo que deben los clientes, los cheques de terceros en cartera y los pedidos confirmados sin entregar, contra su límite de crédito."
      exportar={data ? exportar : undefined}
    >
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">Solo lectura — datos de Odoo (deudores por ventas, cheques de terceros en cartera y pedidos confirmados sin entregar).</p>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      {data && (
        <p className="rounded border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-400">
          Los cheques se toman desde hoy {dayLabel(data.asOf)} en adelante — no se cuenta el historial de cheques ya vencidos.
        </p>
      )}

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {query.isLoading || !data ? (
        <div className="h-24 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard label="Total por Cobrar" value={data.totales.totalPorCobrar} exact={exactKpis} onToggle={toggleExactKpis} />
          <KpiCard label="Cheques Activos" value={data.totales.totalChequesActivos} exact={exactKpis} onToggle={toggleExactKpis} />
          <KpiCard label="Pedidos Pendientes" value={data.totales.pedidosPendientes} exact={exactKpis} onToggle={toggleExactKpis} />
          <KpiCard label="Total Crédito" value={data.totales.totalCredito} highlight exact={exactKpis} onToggle={toggleExactKpis} />
          <KpiCard label="Límite de Crédito" value={data.totales.limiteCredito} exact={exactKpis} onToggle={toggleExactKpis} />
        </div>
      )}

      <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium text-slate-300">Distribución de cheques por mes</h3>
            <p className="text-xs text-slate-500">
              {selectedClient ? `${selectedClient.partnerName} — ` : 'Todos los clientes — '}
              cheques en cartera por fecha de pago, mes actual en adelante.
            </p>
          </div>
          {selectedPartnerId !== null && (
            <button
              type="button"
              onClick={() => setSelectedPartnerId(null)}
              className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              Ver todos los clientes
            </button>
          )}
        </div>
        {query.isLoading || !data ? (
          <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
        ) : (
          <CreditoChequesChart data={chartData} />
        )}
      </section>

      <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h3 className="text-sm font-medium text-slate-300">Clientes</h3>
        <p className="-mt-2 text-xs text-slate-500">
          Click en un cliente para ver su distribución de cheques arriba. "Por Cobrar" y "Pedidos Pendientes" con{' '}
          <span className="underline decoration-dotted decoration-slate-500 underline-offset-4">subrayado punteado</span> incluyen monto de
          Presupuesto (INV/, no factura real), pasá el mouse para ver cuánto.
        </p>
        {query.isLoading || !data ? (
          <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
        ) : (
          <CreditoChequesTable
            rows={data.clientes}
            chequesPorMesPorCliente={data.chequesPorMesPorCliente}
            selectedPartnerId={selectedPartnerId}
            onSelectClient={(id) => setSelectedPartnerId((prev) => (prev === id ? null : id))}
            sortBy={sortBy}
            onSortByChange={setSortBy}
          />
        )}
      </section>
    </div>
    </Objetivo>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function CreditoChequesApp({ dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <CreditoChequesInner />
    </QueryProvider>
  );
}
