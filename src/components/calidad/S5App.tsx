import { useMemo, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { armarSeguimiento, type Auditoria, type S5Guardado } from './s5-calc';
import { SgcEditableContext, useSgcEditable } from './sgc-ui';
import S5Resumen from './S5Resumen';
import S5Auditorias from './S5Auditorias';

type Vista = 'resumen' | 'auditorias';
const VISTAS: { v: Vista; label: string }[] = [
  { v: 'resumen', label: 'Seguimiento' },
  { v: 'auditorias', label: 'Auditorías' },
];

function S5Inner() {
  const editable = useSgcEditable();
  const query = useApiQuery<S5Guardado>(['calidad-5s'], '/api/calidad-5s');
  const [vista, setVista] = useState<Vista>('resumen');
  const [error, setError] = useState<string | null>(null);
  const auditorias = query.data?.auditorias ?? [];
  const seguimiento = useMemo(() => armarSeguimiento(auditorias), [auditorias]);

  const llamar = async (method: 'POST' | 'DELETE', body: unknown) => {
    setError(null);
    const res = await fetch('/api/calidad-5s', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      setError(json.error ?? `Error ${res.status}`);
      return false;
    }
    await query.refetch();
    return true;
  };
  const guardar = (a: Auditoria) => llamar('POST', a);
  const borrar = (id: string) => llamar('DELETE', { id });

  if (query.isLoading) return <p className="text-sm text-slate-500">Cargando auditorías…</p>;
  if (query.error) return <p className="text-sm text-status-red">No se pudo cargar: {(query.error as Error).message}</p>;
  if (query.data && !query.data.disponible)
    return (
      <p className="rounded-lg border border-status-yellow/40 bg-status-yellow/10 p-4 text-sm text-status-yellow">
        Falta crear la tabla en Supabase: correr <b>docs/calidad-5s-schema.sql</b> en el SQL editor. Ese script también carga las auditorías de noviembre de la planilla.
      </p>
    );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {VISTAS.map((x) => (
          <button
            key={x.v}
            onClick={() => setVista(x.v)}
            className={`rounded-md px-3 py-1.5 text-sm transition ${vista === x.v ? 'bg-brand-600 font-medium text-white' : 'border border-slate-700 text-slate-300 hover:bg-slate-800'}`}
          >
            {x.label}
          </button>
        ))}
        {!editable && <span className="ml-auto rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-400" title="Solo Laura y el dev cargan auditorías">👁 Solo lectura</span>}
      </div>
      {error && <p className="rounded border border-status-red/40 bg-status-red/10 px-3 py-2 text-sm text-status-red">{error}</p>}
      {vista === 'resumen' ? (
        <S5Resumen seguimiento={seguimiento} onCargar={() => setVista('auditorias')} objetivos={query.data?.objetivos} />
      ) : (
        <S5Auditorias auditorias={auditorias} onGuardar={guardar} onBorrar={borrar} />
      )}
    </div>
  );
}

export default function S5App({ editable = false }: { editable?: boolean }) {
  return (
    <QueryProvider>
      <SgcEditableContext.Provider value={editable}>
        <S5Inner />
      </SgcEditableContext.Provider>
    </QueryProvider>
  );
}
