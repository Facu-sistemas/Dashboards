import { useCallback, useEffect, useRef, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { SECCIONES, type CierresSgc, type SeccionSgc, type SgcDatos, type SgcGuardado } from './sgc-types';
import SgcCierres from './SgcCierres';
import { SgcEditableContext, useSgcEditable } from './sgc-ui';
import { SGC_PLANTILLA, SGC_USAR_EJEMPLO } from './sgc-plantilla';
import { mesActual, resumenMatriz } from './sgc-calc';
import SgcResumen, { type Destino } from './SgcResumen';
import SgcMatriz from './SgcMatriz';
import SgcHallazgos from './SgcHallazgos';
import SgcAcciones from './SgcAcciones';
import SgcChecklist from './SgcChecklist';

type Vista = Destino['vista'] | 'resumen' | 'cierres';
const VISTAS: { v: Vista; label: string }[] = [
  { v: 'resumen', label: 'Resumen' },
  { v: 'general', label: 'Matriz general' },
  { v: 'hallazgos', label: 'No conformidades' },
  { v: 'acciones', label: 'Plan de acción' },
  { v: 'checklists', label: 'Procedimientos' },
  { v: 'cierres', label: 'Cierres mensuales' },
];
type EstadoGuardado = 'idle' | 'guardando' | 'ok' | 'error';

const GRUPOS_PROCEDIMIENTOS = ['General (requisito ISO 9001)', 'Operativo (procesos productivos)'];

function SgcInner() {
  const editable = useSgcEditable();
  const query = useApiQuery<SgcGuardado>(['calidad-sgc'], '/api/calidad-sgc');
  const cierres = useApiQuery<CierresSgc>(['calidad-sgc-cierres'], '/api/calidad-sgc-cierres');
  const [cerrando, setCerrando] = useState(false);
  const cerrarMes = async (mes: string) => {
    setCerrando(true);
    try {
      // Antes de sacar la foto, que se termine de guardar lo último que se editó.
      await new Promise((r) => setTimeout(r, 900));
      const res = await fetch('/api/calidad-sgc-cierres', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mes }),
      });
      const body = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !body.ok) alert(`No se pudo cerrar el mes: ${body.error ?? res.status}`);
      await cierres.refetch();
    } finally {
      setCerrando(false);
    }
  };
  const [datos, setDatos] = useState<SgcDatos | null>(null);
  const [vista, setVista] = useState<Vista>(() => {
    const h = typeof location !== 'undefined' ? location.hash.slice(1) || (new URLSearchParams(location.search).get('vista') ?? '') : '';
    return VISTAS.some((x) => x.v === h) ? (h as Vista) : 'resumen';
  });
  const [foco, setFoco] = useState<string | null>(null);
  // Viene del Tablero central: ?vista=hallazgos&dueno=produccion abre No conformidades ya filtrado por ese dueño.
  const [duenoUrl] = useState<string | null>(() => (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('dueno') : null));
  const [filtroH, setFiltroH] = useState<'sin_tratamiento' | 'abiertos' | 'finalizado'>('abiertos');
  const [filtroA, setFiltroA] = useState<'vencida' | 'abiertas' | 'por_vencer' | 'finalizada'>('abiertas');
  const [guardado, setGuardado] = useState<EstadoGuardado>('idle');
  const [sinGuardar, setSinGuardar] = useState<Set<SeccionSgc>>(new Set());
  const timers = useRef<Partial<Record<SeccionSgc, ReturnType<typeof setTimeout>>>>({});

  // Mezcla lo guardado en Supabase con la plantilla (ejemplo o vacía) para las secciones que nunca se guardaron.
  useEffect(() => {
    if (datos || !query.data) return;
    const d = { ...SGC_PLANTILLA } as Record<SeccionSgc, unknown>;
    const faltan = new Set<SeccionSgc>();
    for (const s of SECCIONES) {
      const g = query.data.secciones[s];
      if (g) d[s] = g.datos;
      else faltan.add(s);
    }
    setDatos(d as unknown as SgcDatos);
    setSinGuardar(faltan);
  }, [query.data, datos]);

  useEffect(() => {
    history.replaceState(null, '', vista === 'resumen' ? location.pathname + location.search : `#${vista}`);
  }, [vista]);

  const disponible = query.data?.disponible ?? false;

  // Primera apertura con la tabla ya creada: graba las secciones que todavía salen de la planilla,
  // así el punto de partida queda en la base y desde ahí se edita.
  const sembrado = useRef(false);
  useEffect(() => {
    if (!datos || !disponible || sembrado.current || !SGC_USAR_EJEMPLO || !editable) return;
    sembrado.current = true;
    for (const s of sinGuardar) guardar(s, datos[s]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, disponible]);

  const guardar = useCallback(
    (s: SeccionSgc, valor: unknown) => {
      if (!disponible) return;
      setGuardado('guardando');
      clearTimeout(timers.current[s]);
      timers.current[s] = setTimeout(async () => {
        try {
          const res = await fetch('/api/calidad-sgc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ seccion: s, datos: valor }),
          });
          const body = (await res.json()) as { ok: boolean };
          if (res.ok && body.ok) {
            setGuardado('ok');
            setSinGuardar((prev) => {
              const n = new Set(prev);
              n.delete(s);
              return n;
            });
          } else setGuardado('error');
        } catch {
          setGuardado('error');
        }
      }, 700);
    },
    [disponible]
  );

  const set = <K extends SeccionSgc>(s: K, valor: SgcDatos[K]) => {
    if (!editable) return;
    let v = valor;
    // Las matrices registran solas el % del mes en curso para el gráfico de evolución.
    if (s === 'general') {
      const m = valor as SgcDatos['general'];
      const total = resumenMatriz(m).total;
      if (total !== null) v = { ...m, historial: { ...m.historial, [mesActual()]: Math.round(total * 100) / 100 } } as SgcDatos[K];
    }
    setDatos((d) => (d ? { ...d, [s]: v } : d));
    guardar(s, v);
  };

  const ir = (d: Destino) => {
    if (d.vista === 'general') setFoco(d.area ?? null);
    if (d.vista === 'hallazgos' && d.filtro) setFiltroH(d.filtro);
    if (d.vista === 'acciones' && d.filtro) setFiltroA(d.filtro);
    setVista(d.vista);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const usarFoco = useCallback(() => setFoco(null), []);

  if (query.isError) return <p className="rounded-lg border border-status-red/40 bg-status-red/10 p-4 text-sm text-status-red">No se pudo leer el tablero: {(query.error as Error).message}</p>;
  if (!datos) return <p className="py-12 text-center text-sm text-slate-500">Cargando…</p>;

  const usandoEjemplo = SGC_USAR_EJEMPLO && sinGuardar.size > 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
          {VISTAS.map((x) => (
            <button
              key={x.v}
              onClick={() => setVista(x.v)}
              className={`rounded-md px-3 py-1.5 text-sm transition ${vista === x.v ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
            >
              {x.label}
            </button>
          ))}
        </nav>
        <span className="text-xs text-slate-400">
          {!editable ? (
            <span
              className="rounded-full bg-slate-800 px-3 py-1 text-slate-300"
              title="El tablero SGC lo editan solo Laura y el dev. Podés ver todo, filtrar y abrir el detalle."
            >
              👁 Solo lectura
            </span>
          ) : !disponible ? (
            <span className="text-status-yellow" title="Correr docs/calidad-sgc-schema.sql en Supabase">
              Falta crear la tabla en Supabase: los cambios no se guardan.
            </span>
          ) : guardado === 'guardando' ? (
            'Guardando…'
          ) : guardado === 'ok' ? (
            <span className="text-status-green">Guardado ✓</span>
          ) : guardado === 'error' ? (
            <span className="text-status-red">No se pudo guardar el último cambio.</span>
          ) : null}
        </span>
      </div>

      {usandoEjemplo && (
        <p className="rounded-lg border border-status-yellow/30 bg-status-yellow/10 px-4 py-2 text-xs text-status-yellow">
          Datos iniciales tomados de la planilla de Google Sheets. A partir de acá se editan y se guardan en este tablero.
        </p>
      )}

      {vista === 'resumen' && <SgcResumen datos={datos} ir={ir} />}
      {vista === 'general' && <SgcMatriz key="general" matriz={datos.general} onChange={(m) => set('general', m)} foco={foco} onFocoUsado={usarFoco} />}
      {vista === 'hallazgos' && <SgcHallazgos key={filtroH} duenoInicial={duenoUrl} hallazgos={datos.hallazgos} onChange={(h) => set('hallazgos', h)} filtroInicial={filtroH} />}
      {vista === 'acciones' && <SgcAcciones key={filtroA} acciones={datos.acciones} onChange={(a) => set('acciones', a)} filtroInicial={filtroA} />}
      {vista === 'cierres' && <SgcCierres datos={datos} cierres={cierres.data} mesActual={mesActual()} onCerrar={cerrarMes} cerrando={cerrando} />}
      {vista === 'checklists' && (
        // El ejercicio de recall se sacó de la pantalla a pedido del usuario; sus datos siguen guardados en calidad_sgc.recall.
        <div className="max-w-3xl">
          <SgcChecklist
            titulo="Procedimientos del SGC"
            subtitulo="Generales (requisitos ISO 9001) y operativos (procesos productivos)."
            items={datos.procedimientos}
            onChange={(i) => set('procedimientos', i)}
            gruposFijos={GRUPOS_PROCEDIMIENTOS}
          />
        </div>
      )}
    </div>
  );
}

export default function SgcApp({ editable = false }: { editable?: boolean }) {
  return (
    <QueryProvider>
      <SgcEditableContext.Provider value={editable}>
        <SgcInner />
      </SgcEditableContext.Provider>
    </QueryProvider>
  );
}
