import { useMemo } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { stockIdeal } from '@/lib/espumado-catalogo';
import type { EspumadoStockFila } from '@/lib/espumado-stock';

interface StockResult {
  fecha: string;
  disponible: boolean;
  filas: EspumadoStockFila[];
}

function hoyLocal(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}

/** Consulta rápida y de solo lectura: cuántos bloques hay hoy por color y medida. Se alimenta sola con lo que se carga en «Stock y carga del día». */
export default function EspumadoStockHoyPanel() {
  const hoy = hoyLocal();
  const q = useApiQuery<StockResult>(['espumado-stock-hoy', hoy], `/api/espumado-stock?fecha=${hoy}`);

  const grupos = useMemo(() => {
    const m = new Map<string, EspumadoStockFila[]>();
    for (const f of q.data?.filas ?? []) {
      const l = m.get(f.tipo);
      if (l) l.push(f);
      else m.set(f.tipo, [f]);
    }
    return [...m.entries()];
  }, [q.data]);

  if (q.isLoading) return <div className="h-64 animate-pulse-slow rounded-lg bg-slate-800/60" />;
  if (q.isError || !q.data) {
    return <p className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">No se pudo cargar el stock.</p>;
  }

  return (
    <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 p-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">Stock de bloques a hoy ({hoy.split('-').reverse().join('/')})</h3>
          <p className="text-xs text-slate-500">
            Solo consulta. Parte del último conteo y le suma la producción y le resta lo transferido que se cargó en «Stock y carga del día»;
            no hace falta recontar todos los días.
          </p>
        </div>
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
      </div>
      <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
        {grupos.map(([tipo, filas]) => (
          <div key={tipo} className="rounded-md border border-slate-800">
            <p className="border-b border-slate-800 bg-slate-950/50 px-3 py-1.5 text-xs font-semibold text-slate-300">{tipo}</p>
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-1 text-left font-normal">Medida</th>
                  <th className="px-3 py-1 text-right font-normal" title="Unidades que hay hoy: conteo inicial + producción − consumo, venta y no conforme cargados.">
                    Stock
                  </th>
                  <th className="px-3 py-1 text-right font-normal" title="Stock ideal de la hoja kanban.">
                    Ideal
                  </th>
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {filas.map((f) => {
                  const ideal = stockIdeal(f.tipo, f.medida);
                  const bajo = ideal > 0 && f.final < ideal;
                  return (
                    <tr key={f.medida} className="border-t border-slate-800/60">
                      <td className="px-3 py-1">{f.medida}</td>
                      <td className={`px-3 py-1 text-right tabular-nums font-medium ${f.final < 0 ? 'text-status-red' : bajo ? 'text-status-yellow' : ''}`}>
                        {f.final}
                      </td>
                      <td className="px-3 py-1 text-right tabular-nums text-slate-500">{ideal || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}
