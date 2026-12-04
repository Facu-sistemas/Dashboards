import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import Tip from '@/components/shared/Tip';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { AREAS_POSTULACION, ESTADOS_POSTULACION, type EstadoPostulacion } from '@/lib/postulaciones';
import type { ListadoPostulaciones, Postulacion } from '@/lib/supabase/rrhh-postulaciones';

const QUERY_KEY = ['rrhh-postulaciones'];

const ETIQUETA: Record<EstadoPostulacion, string> = {
  nueva: 'Nueva',
  vista: 'Vista',
  contactada: 'Contactada',
  descartada: 'Descartada',
};
const AYUDA: Record<EstadoPostulacion, string> = {
  nueva: 'Llegó y nadie la abrió todavía. Pasa a "Vista" sola cuando abrís el detalle.',
  vista: 'Alguien de RRHH ya la abrió.',
  contactada: 'Se la llamó o se le escribió.',
  descartada: 'No sigue en el proceso. Queda guardada igual.',
};
const COLOR: Record<EstadoPostulacion, string> = {
  nueva: 'border-brand-700 bg-brand-500/10 text-brand-300',
  vista: 'border-slate-700 text-slate-200',
  contactada: 'border-emerald-700 bg-emerald-500/10 text-emerald-300',
  descartada: 'border-rose-800 bg-rose-500/10 text-rose-300',
};

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

async function guardar(id: string, cambios: { estado?: EstadoPostulacion; nota?: string | null }): Promise<void> {
  const res = await fetch('/api/rrhh-postulaciones', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...cambios }),
  });
  const json = (await res.json()) as { ok: boolean; error?: string };
  if (!res.ok || !json.ok) throw new Error(json.error ?? 'No se pudo guardar.');
}

async function borrar(id: string): Promise<void> {
  const res = await fetch('/api/rrhh-postulaciones', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  const json = (await res.json()) as { ok: boolean; error?: string };
  if (!res.ok || !json.ok) throw new Error(json.error ?? 'No se pudo borrar.');
}

function PostulacionesInner() {
  const queryClient = useQueryClient();
  const query = useApiQuery<ListadoPostulaciones>(QUERY_KEY, '/api/rrhh-postulaciones');
  const [busqueda, setBusqueda] = useState('');
  const [area, setArea] = useState<string>('todas');
  const [estado, setEstado] = useState<'activas' | 'todas' | EstadoPostulacion>('activas');
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Borrado en dos pasos: el primer clic pide confirmar, el segundo borra (sin ventanas del navegador).
  const [confirmarBorrado, setConfirmarBorrado] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);

  const lista = query.data?.postulaciones ?? [];

  const conteo = useMemo(() => {
    const c: Record<EstadoPostulacion, number> = { nueva: 0, vista: 0, contactada: 0, descartada: 0 };
    for (const p of lista) c[p.estado] += 1;
    return c;
  }, [lista]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return lista.filter((p) => {
      if (estado === 'activas' && p.estado === 'descartada') return false;
      if (estado !== 'activas' && estado !== 'todas' && p.estado !== estado) return false;
      if (area !== 'todas' && p.area !== area) return false;
      if (!q) return true;
      return `${p.nombre} ${p.apellido} ${p.localidad} ${p.telefono} ${p.email ?? ''}`.toLowerCase().includes(q);
    });
  }, [lista, busqueda, area, estado]);

  function actualizarLocal(id: string, cambios: Partial<Postulacion>) {
    queryClient.setQueryData<ListadoPostulaciones>(QUERY_KEY, (d) =>
      d ? { ...d, postulaciones: d.postulaciones.map((p) => (p.id === id ? { ...p, ...cambios } : p)) } : d,
    );
  }

  async function cambiar(p: Postulacion, cambios: { estado?: EstadoPostulacion; nota?: string | null }) {
    setError(null);
    const previo = { estado: p.estado, nota: p.nota };
    actualizarLocal(p.id, cambios);
    try {
      await guardar(p.id, cambios);
    } catch (err) {
      actualizarLocal(p.id, previo);
      setError(`${p.nombre} ${p.apellido}: ${err instanceof Error ? err.message : 'No se pudo guardar.'}`);
    }
  }

  async function eliminar(p: Postulacion) {
    setError(null);
    setBorrando(p.id);
    try {
      await borrar(p.id);
      queryClient.setQueryData<ListadoPostulaciones>(QUERY_KEY, (d) => (d ? { ...d, postulaciones: d.postulaciones.filter((x) => x.id !== p.id) } : d));
      setAbierta(null);
    } catch (err) {
      setError(`${p.nombre} ${p.apellido}: ${err instanceof Error ? err.message : 'No se pudo borrar.'}`);
    } finally {
      setBorrando(null);
      setConfirmarBorrado(null);
    }
  }

  function abrir(p: Postulacion) {
    const nueva = abierta === p.id ? null : p.id;
    setAbierta(nueva);
    setConfirmarBorrado(null);
    if (nueva && p.estado === 'nueva' && query.data?.disponible) void cambiar(p, { estado: 'vista' });
  }

  const control = 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 focus:border-brand-500 focus:outline-none';

  return (
    <div className="flex flex-col gap-6">
      {query.data && !query.data.disponible && (
        <section className="flex flex-col gap-2 rounded-lg border border-amber-700/50 bg-amber-500/10 p-4 text-sm text-amber-200">
          <p className="font-medium">Falta crear la tabla y el bucket en Supabase.</p>
          <p>Hay que correr una vez el SQL de <code>docs/rrhh-postulaciones.sql</code> en el SQL editor de Supabase. Hasta entonces el formulario del sitio no puede guardar.</p>
          {query.data.error && <p className="text-xs text-amber-300/80">Detalle: {query.data.error}</p>}
        </section>
      )}
      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar las postulaciones: {(query.error as Error).message}</p>
      )}
      {error && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{error}</p>}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {ESTADOS_POSTULACION.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => setEstado(e)}
            className={`rounded-lg border bg-slate-900 p-4 text-left transition-colors hover:border-slate-600 ${estado === e ? 'border-brand-500' : 'border-slate-800'}`}
          >
            <Tip text={`${AYUDA[e]} Cuenta las postulaciones en este estado (todas las áreas). Clic para filtrar.`}>
              <p className="text-xs uppercase tracking-wide text-slate-500">{ETIQUETA[e]}</p>
            </Tip>
            <p className="mt-1 text-2xl font-semibold text-slate-100">{query.isLoading ? '…' : conteo[e]}</p>
          </button>
        ))}
      </section>

      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-300">
        <label className="flex flex-col gap-1">
          Buscar
          <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre, ciudad, teléfono o email" className={`w-64 placeholder:text-slate-600 ${control}`} />
        </label>
        <label className="flex flex-col gap-1">
          Área
          <select value={area} onChange={(e) => setArea(e.target.value)} className={`min-w-[10rem] ${control}`}>
            <option value="todas">Todas</option>
            {AREAS_POSTULACION.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Estado
          <select value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} className={`min-w-[10rem] ${control}`}>
            <option value="activas">Sin descartadas</option>
            <option value="todas">Todas</option>
            {ESTADOS_POSTULACION.map((e) => <option key={e} value={e}>{ETIQUETA[e]}</option>)}
          </select>
        </label>
        <p className="ml-auto text-xs text-slate-500">{query.isLoading ? '' : `${visibles.length} de ${lista.length} postulaciones`}</p>
      </div>

      {query.isLoading ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : visibles.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">{lista.length === 0 ? 'Todavía no llegó ninguna postulación.' : 'Ninguna postulación coincide con el filtro.'}</p>
      ) : (
        <ul className="divide-y divide-slate-800 overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
          {visibles.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => abrir(p)} aria-expanded={abierta === p.id} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-800/40">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-100">{p.apellido}, {p.nombre}</p>
                  <p className="truncate text-xs text-slate-500">{p.area} · {p.localidad} · {fecha(p.creadaEn)}{p.tieneCv ? ' · con CV' : ' · sin CV'}</p>
                </div>
                <span className={`rounded border px-2 py-0.5 text-xs ${COLOR[p.estado]}`}>{ETIQUETA[p.estado]}</span>
              </button>
              {abierta === p.id && (
                <div className="grid gap-4 border-t border-slate-800 bg-slate-950/40 px-4 py-4 text-sm text-slate-300 md:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <p><span className="text-slate-500">Teléfono:</span> <a className="text-brand-300 hover:underline" href={`tel:${p.telefono.replace(/[^\d+]/g, '')}`}>{p.telefono}</a></p>
                    <p><span className="text-slate-500">Email:</span> {p.email ? <a className="text-brand-300 hover:underline" href={`mailto:${p.email}`}>{p.email}</a> : '—'}</p>
                    <p><span className="text-slate-500">Vive en:</span> {p.localidad}</p>
                    <p><span className="text-slate-500">Área:</span> {p.area}</p>
                    {p.experiencia && <p className="whitespace-pre-line"><span className="text-slate-500">Experiencia:</span> {p.experiencia}</p>}
                    {p.tieneCv ? (
                      <a className="self-start rounded border border-brand-600 px-3 py-1.5 text-brand-300 hover:bg-brand-500/10" href={`/api/rrhh-postulaciones?cv=${p.id}`} target="_blank" rel="noopener">
                        Abrir CV{p.cvNombre ? ` (${p.cvNombre})` : ''}
                      </a>
                    ) : (
                      <p className="text-slate-500">No adjuntó CV.</p>
                    )}
                  </div>
                  <div className="flex flex-col gap-3">
                    <label className="flex flex-col gap-1">
                      Estado
                      <select value={p.estado} onChange={(e) => void cambiar(p, { estado: e.target.value as EstadoPostulacion })} className={`max-w-[14rem] ${control}`}>
                        {ESTADOS_POSTULACION.map((e) => <option key={e} value={e}>{ETIQUETA[e]}</option>)}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      Nota interna
                      <textarea
                        defaultValue={p.nota ?? ''}
                        rows={3}
                        maxLength={1000}
                        onBlur={(e) => {
                          const nota = e.target.value.trim() || null;
                          if (nota !== (p.nota ?? null)) void cambiar(p, { nota });
                        }}
                        placeholder="Se guarda al salir del campo"
                        className={`placeholder:text-slate-600 ${control}`}
                      />
                    </label>
                    {p.revisadoPor && p.revisadoEn && <p className="text-xs text-slate-500">Último cambio: {p.revisadoPor}, {fecha(p.revisadoEn)}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                      {confirmarBorrado === p.id ? (
                        <>
                          <p className="text-xs text-rose-300">¿Borrar la postulación y su CV? No se puede deshacer.</p>
                          <button
                            type="button"
                            disabled={borrando === p.id}
                            onClick={() => void eliminar(p)}
                            className="rounded border border-rose-700 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-60"
                          >
                            {borrando === p.id ? 'Borrando…' : 'Sí, borrar'}
                          </button>
                          <button type="button" onClick={() => setConfirmarBorrado(null)} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <Tip text="Borra la postulación completa (datos y CV). Pide confirmación y no se puede deshacer. Igual, cada postulación se borra sola a los 12 meses.">
                          <button
                            type="button"
                            onClick={() => setConfirmarBorrado(p.id)}
                            className="rounded border border-rose-900 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
                          >
                            Borrar postulación
                          </button>
                        </Tip>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PostulacionesApp() {
  return (
    <QueryProvider>
      <PostulacionesInner />
    </QueryProvider>
  );
}
