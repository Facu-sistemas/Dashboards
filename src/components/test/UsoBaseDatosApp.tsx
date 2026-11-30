import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import type { UsoBaseDatos } from '@/lib/supabase/uso-base-datos';

const MB = 1024 * 1024;

function fmtMb(bytes: number): string {
  const mb = bytes / MB;
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
}

function nivel(pct: number) {
  if (pct >= 90) return { barra: 'bg-status-red', texto: 'text-status-red', etiqueta: 'Crítico' };
  if (pct >= 70) return { barra: 'bg-status-yellow', texto: 'text-status-yellow', etiqueta: 'Atención' };
  return { barra: 'bg-status-green', texto: 'text-status-green', etiqueta: 'Normal' };
}

function Medidor({ titulo, usado, limite, ayuda }: { titulo: string; usado: number; limite: number; ayuda: string }) {
  const pct = limite > 0 ? (usado / limite) * 100 : 0;
  const n = nivel(pct);
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={ayuda}>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-sm font-medium text-slate-300">{titulo}</h3>
        <span className={`text-xs font-medium ${n.texto}`}>{n.etiqueta}</span>
      </div>
      <div className="mt-2 flex items-baseline gap-3">
        <span className={`text-3xl font-semibold ${n.texto}`}>{pct.toFixed(1)}%</span>
        <span className="text-sm text-slate-400">
          {fmtMb(usado)} de {fmtMb(limite)}
        </span>
      </div>
      <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full ${n.barra}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
    </div>
  );
}

function Inner() {
  const query = useApiQuery<UsoBaseDatos>(['uso-base-datos'], '/api/uso-base-datos');
  const d = query.data;

  if (query.isLoading) return <p className="text-sm text-slate-400">Cargando…</p>;
  if (query.isError || !d) {
    return (
      <p className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">
        No se pudieron cargar los datos: {(query.error as Error | null)?.message ?? 'error desconocido'}
      </p>
    );
  }
  if (!d.disponible) {
    return (
      <p className="rounded border border-status-yellow/40 bg-status-yellow/10 p-3 text-sm text-status-yellow">
        Falta correr <code>docs/uso-base-datos.sql</code> en Supabase (SQL editor) para crear la función{' '}
        <code>public.uso_base_datos()</code>.
      </p>
    );
  }

  const totalTablas = d.tablas.reduce((s, t) => s + t.bytes, 0);
  const maxTabla = d.tablas[0]?.bytes ?? 1;
  const storageTotal = d.storage.reduce((s, b) => s + b.bytes, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Medidor
          titulo="Base de datos"
          usado={d.dbBytes}
          limite={d.limiteDbBytes}
          ayuda={`Tamaño total de la base (pg_database_size), incluye tablas, índices y esquemas internos de Supabase. Límite del plan: ${fmtMb(d.limiteDbBytes)} (500 MB = plan Free de Supabase; configurable con SUPABASE_DB_LIMIT_MB). Verde menor a 70%, amarillo menor a 90%, rojo desde 90%.`}
        />
        <Medidor
          titulo="Almacenamiento (Storage)"
          usado={storageTotal}
          limite={d.limiteStorageBytes}
          ayuda={`Suma del tamaño de los archivos de todos los buckets (storage.objects). Límite: ${fmtMb(d.limiteStorageBytes)} (1 GB = plan Free; configurable con SUPABASE_STORAGE_LIMIT_MB).`}
        />
      </div>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h3
          className="text-sm font-medium text-slate-300"
          title="Tablas del esquema public ordenadas por tamaño total (datos + índices + TOAST, pg_total_relation_size). Las filas son estimadas (reltuples de pg_class), no un conteo exacto."
        >
          Tablas por tamaño
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Tablas propias: {fmtMb(totalTablas)} de {fmtMb(d.dbBytes)} totales. El resto lo ocupan los esquemas internos de Supabase.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-left text-xs text-slate-400">
                <th className="py-1.5 pr-3 font-medium">Tabla</th>
                <th className="py-1.5 pr-3 text-right font-medium" title="pg_total_relation_size: datos + índices + TOAST">Tamaño</th>
                <th className="py-1.5 pr-3 text-right font-medium" title="Tamaño de la tabla sobre el límite del plan">% del límite</th>
                <th className="py-1.5 pr-3 text-right font-medium" title="Estimación de pg_class.reltuples">Filas aprox.</th>
                <th className="w-1/3 py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody>
              {d.tablas.slice(0, 25).map((t) => (
                <tr key={t.tabla} className="border-b border-slate-800/60">
                  <td className="py-1.5 pr-3 font-mono text-xs text-slate-200">{t.tabla}</td>
                  <td className="py-1.5 pr-3 text-right text-slate-200">{fmtMb(t.bytes)}</td>
                  <td className="py-1.5 pr-3 text-right text-slate-400">{((t.bytes / d.limiteDbBytes) * 100).toFixed(2)}%</td>
                  <td className="py-1.5 pr-3 text-right text-slate-400">{t.filas.toLocaleString('es-AR')}</td>
                  <td className="py-1.5">
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div className="h-full bg-brand-500" style={{ width: `${(t.bytes / maxTabla) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {d.tablas.length > 25 && <p className="mt-2 text-xs text-slate-500">Se muestran las 25 más grandes de {d.tablas.length}.</p>}
      </section>

      {d.storage.length > 0 && (
        <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
          <h3 className="text-sm font-medium text-slate-300" title="Tamaño de archivos por bucket, según metadata.size de storage.objects">
            Buckets de Storage
          </h3>
          <ul className="mt-2 divide-y divide-slate-800/60 text-sm">
            {d.storage.map((b) => (
              <li key={b.bucket} className="flex justify-between py-1.5">
                <span className="font-mono text-xs text-slate-200">{b.bucket}</span>
                <span className="text-slate-400">
                  {fmtMb(b.bytes)} · {b.archivos.toLocaleString('es-AR')} archivos
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function UsoBaseDatosApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
