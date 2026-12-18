import { useMemo, useState } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import type { ConsumoFila } from '@/lib/espumado-plan';

interface AnalisisResult {
  dias: number;
  desde: string;
  primerDia: string | null;
  disponible: boolean;
  filas: ConsumoFila[];
}

const RANGOS = [30, 60, 90] as const;
const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

function fecha(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export default function EspumadoAnalisisPanel() {
  const [dias, setDias] = useState<number>(90);
  const [verPor, setVerPor] = useState<'medida' | 'tipo'>('medida');
  const query = useApiQuery<AnalisisResult>(['espumado-analisis', dias], `/api/espumado-analisis?dias=${dias}`);
  const data = query.data;

  const filas = useMemo(() => {
    if (!data) return [];
    if (verPor === 'medida') return [...data.filas].filter((f) => f.consumo > 0).sort((a, b) => b.consumo - a.consumo);
    const por = new Map<string, ConsumoFila>();
    for (const f of data.filas) {
      const x = por.get(f.tipo) ?? { tipo: f.tipo, medida: 'Todas', consumo: 0, kg: 0, diasConConsumo: 0, porDia: 0, stock: 0, ideal: 0 };
      x.consumo += f.consumo;
      x.kg += f.kg;
      x.diasConConsumo = Math.max(x.diasConConsumo, f.diasConConsumo);
      x.porDia += f.porDia;
      x.stock += f.stock;
      x.ideal += f.ideal;
      por.set(f.tipo, x);
    }
    return [...por.values()].filter((f) => f.consumo > 0).sort((a, b) => b.consumo - a.consumo);
  }, [data, verPor]);

  const maxConsumo = filas[0]?.consumo ?? 0;
  const totalUnid = filas.reduce((a, f) => a + f.consumo, 0);
  const totalKg = filas.reduce((a, f) => a + f.kg, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
          Período
          {RANGOS.map((r) => (
            <button
              key={r}
              onClick={() => setDias(r)}
              className={`rounded-full border px-3 py-1 ${dias === r ? 'border-brand-500 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              {r} días
            </button>
          ))}
          <span className="ml-3">Ver por</span>
          {(['medida', 'tipo'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setVerPor(v)}
              className={`rounded-full border px-3 py-1 ${verPor === v ? 'border-brand-500 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              {v === 'medida' ? 'Color y medida' : 'Solo color'}
            </button>
          ))}
        </div>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}
      {data && !data.disponible && (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">
          Falta crear la tabla <code>espumado_dia</code> en Supabase (el SQL está en <code>src/lib/supabase/espumado-dia.ts</code>).
        </p>
      )}

      {query.isLoading || !data ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
          <div className="border-b border-slate-800 p-4">
            <h3 className="text-sm font-semibold text-slate-200">Qué bloques se consumen con más frecuencia</h3>
            <p className="text-xs text-slate-500">
              Consumo = colchones + living cargados en «Stock y carga», desde el {fecha(data.desde)}.{' '}
              {data.primerDia
                ? `El primer día con datos cargados es el ${fecha(data.primerDia)}: el análisis gana valor a medida que se acumulan días (para recalcular el kanban conviene tener al menos un trimestre).`
                : 'Todavía no hay días cargados en el período.'}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950/50 text-xs text-slate-400">
                <tr>
                  <th className="px-3 py-2">Color</th>
                  <th className="px-3 py-2">Medida</th>
                  <th className="px-3 py-2 text-right" title="Colchones + living cargados en el período (unidades)">Consumo</th>
                  <th className="w-40 px-3 py-2" />
                  <th className="px-3 py-2 text-right" title="Consumo × kg por unidad de cada medida">Kg</th>
                  <th className="px-3 py-2 text-right" title="Días del período en que se consumió al menos una unidad">Días con consumo</th>
                  <th className="px-3 py-2 text-right" title="Consumo ÷ días del período (corridos, no solo los hábiles)">Por día</th>
                  <th className="px-3 py-2 text-right" title="Stock actual ÷ consumo por día: cuántos días alcanza lo que hay">Cobertura</th>
                  <th className="px-3 py-2 text-right" title="Stock ideal de la planilla «kamban» (kanban actual)">Ideal actual</th>
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {filas.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-6 text-center text-sm text-slate-500">
                      Sin consumo cargado en este período.
                    </td>
                  </tr>
                )}
                {filas.map((f) => (
                  <tr key={`${f.tipo}|${f.medida}`} className="border-t border-slate-800">
                    <td className="px-3 py-1.5 font-medium">{f.tipo}</td>
                    <td className="px-3 py-1.5 text-slate-400">{f.medida}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{nf.format(f.consumo)}</td>
                    <td className="px-3 py-1.5">
                      <div className="h-2 rounded bg-slate-800">
                        <div className="h-2 rounded bg-brand-500" style={{ width: `${maxConsumo ? (f.consumo / maxConsumo) * 100 : 0}%` }} />
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{nf.format(f.kg)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{verPor === 'medida' ? f.diasConConsumo : '—'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{nf1.format(f.porDia)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">
                      {f.porDia > 0 ? `${nf1.format(f.stock / f.porDia)} d` : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{nf.format(f.ideal)}</td>
                  </tr>
                ))}
                {filas.length > 0 && (
                  <tr className="border-t border-slate-700 bg-slate-950/40 font-semibold">
                    <td className="px-3 py-2" colSpan={2}>Total</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(totalUnid)}</td>
                    <td />
                    <td className="px-3 py-2 text-right tabular-nums text-slate-400">{nf.format(totalKg)}</td>
                    <td colSpan={4} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
