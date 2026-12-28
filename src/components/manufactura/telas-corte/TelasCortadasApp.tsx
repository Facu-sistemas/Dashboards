import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { CORTES_SEMILLA, type CorteTela, type EstadoCorte } from '@/lib/telas-corte-semilla';
import { aTiempo, avisos, cruzar, normNombre, SIN_PLANIFICAR, type Cruce, type EstadoTelas, type LineaVenta } from '@/lib/telas-corte';

interface LineasResult {
  dias: number;
  lineas: LineaVenta[];
  leidoEn: string;
}

const KEY_LOCAL = 'telas-corte-v1';
const KEY_VISTO = 'telas-corte-visto';
const DIAS = [3, 7, 15, 30, 60] as const;

const ESTADO_TXT: Record<EstadoCorte, string> = {
  ok: 'OK en Odoo',
  tela: 'Tela no está en Odoo',
  producto: 'Producto no existe en Odoo',
  configuracion: 'Configuración no encontrada',
  confirmar: 'Confirmar producto',
};

const inputCls = 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';
const th = 'px-2 py-1.5 font-medium';
const td = 'px-2 py-1.5';

/** Odoo guarda UTC; se muestra en hora argentina (UTC-3). */
function fechaAr(utc: string): string {
  const d = new Date(`${utc.replace(' ', 'T')}Z`);
  d.setUTCHours(d.getUTCHours() - 3);
  const s = d.toISOString();
  return `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;
}

const ahoraOdoo = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

function Btn({ on, peligro, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; peligro?: boolean }) {
  return (
    <button
      type="button"
      {...p}
      className={`rounded border px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        on ? 'border-brand-500 bg-brand-500/15 text-slate-100' : peligro ? 'border-status-red/50 text-status-red hover:bg-status-red/10' : 'border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-slate-100'
      } ${p.className ?? ''}`}
    />
  );
}

function Kpi({ label, value, hint, tono }: { label: string; value: number; hint: string; tono?: 'bad' | 'warn' }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={hint}>
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tono === 'bad' && value ? 'text-status-red' : tono === 'warn' && value ? 'text-status-yellow' : 'text-slate-100'}`}>{value}</p>
      <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function NumCelda({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [t, setT] = useState(String(value));
  useEffect(() => setT(String(value)), [value]);
  const commit = () => {
    const v = Math.max(0, Math.floor(+t || 0));
    setT(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <input
      type="number"
      min={0}
      value={t}
      onChange={(e) => setT(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={`${inputCls} w-16 text-right tabular-nums`}
    />
  );
}

type Guardado = 'cargando' | 'ok' | 'pendiente' | 'guardando' | 'local' | 'conflicto' | 'error';

function Inner() {
  const [dias, setDias] = useState<number>(7);
  const [conCotiz, setConCotiz] = useState(false);
  const [soloSinPlan, setSoloSinPlan] = useState(true);
  const [verGestion, setVerGestion] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [filtro, setFiltro] = useState<'todos' | 'pedidos' | 'cantidad' | 'sin-odoo'>('todos');
  const [nuevo, setNuevo] = useState({ producto: '', tela: '', cantidad: '1' });
  const [st, setSt] = useState<EstadoTelas | null>(null);
  const [guardado, setGuardado] = useState<Guardado>('cargando');
  const [visto, setVisto] = useState<string | null>(null);
  const [permiso, setPermiso] = useState<string>('default');

  const stRef = useRef<EstadoTelas | null>(null);
  const baseRef = useRef<string | null>(null);
  const modoLocal = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const cola = useRef<Promise<void>>(Promise.resolve());
  const avisadas = useRef<Set<number>>(new Set());

  const q = useApiQuery<LineasResult>(['telas-corte', dias], `/api/telas-corte?dias=${dias}`);

  /* carga inicial del estado compartido; si no hay tabla, lo del navegador */
  useEffect(() => {
    let vivo = true;
    try {
      const v = localStorage.getItem(KEY_VISTO);
      if (v) setVisto(v);
      else {
        localStorage.setItem(KEY_VISTO, ahoraOdoo());
        setVisto(ahoraOdoo());
      }
      if ('Notification' in window) setPermiso(Notification.permission);
    } catch {
      /* sin localStorage */
    }
    (async () => {
      try {
        const r = await fetch('/api/telas-corte-estado', { headers: { Accept: 'application/json' } });
        const j = await r.json();
        if (!vivo) return;
        if (!r.ok || !j.ok) throw new Error(j.error ?? 'Error');
        let datos: Partial<EstadoTelas> | null = j.data.disponible ? j.data.datos : null;
        if (j.data.disponible) {
          baseRef.current = j.data.actualizadoEn;
          setGuardado('ok');
        } else {
          modoLocal.current = true;
          try {
            datos = JSON.parse(localStorage.getItem(KEY_LOCAL) ?? 'null');
          } catch {
            datos = null;
          }
          setGuardado('local');
        }
        const e: EstadoTelas = { cortes: datos?.cortes ?? structuredClone(CORTES_SEMILLA), gestion: datos?.gestion ?? {} };
        stRef.current = e;
        setSt(e);
      } catch {
        if (vivo) setGuardado('error');
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  /* se vuelve a leer Odoo cada 5 minutos mientras la pantalla está abierta */
  const refetch = q.refetch;
  useEffect(() => {
    const t = window.setInterval(() => void refetch(), 5 * 60_000);
    return () => window.clearInterval(t);
  }, [refetch]);

  const persistir = useCallback(async () => {
    const actual = stRef.current;
    if (!actual) return;
    if (modoLocal.current) {
      try {
        localStorage.setItem(KEY_LOCAL, JSON.stringify(actual));
      } catch {
        /* sin espacio */
      }
      return setGuardado('local');
    }
    setGuardado('guardando');
    try {
      const r = await fetch('/api/telas-corte-estado', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ datos: actual, base: baseRef.current }) });
      const j = await r.json();
      if (!r.ok || !j.ok) return setGuardado(String(j.error ?? '').startsWith('CONFLICTO') ? 'conflicto' : 'error');
      baseRef.current = j.data.actualizadoEn;
      setGuardado(stRef.current === actual ? 'ok' : 'pendiente');
    } catch {
      setGuardado('error');
    }
  }, []);

  const mutar = useCallback(
    (fn: (s: EstadoTelas) => void) => {
      const base = stRef.current;
      if (!base) return;
      const n = structuredClone(base);
      fn(n);
      stRef.current = n;
      setSt(n);
      setGuardado((g) => (g === 'conflicto' ? g : 'pendiente'));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        cola.current = cola.current.then(persistir);
      }, 500);
    },
    [persistir]
  );

  const lineas = useMemo(() => (q.data?.lineas ?? []).filter((l) => (conCotiz || l.estado === 'sale') && (!soloSinPlan || aTiempo(l))), [q.data, conCotiz, soloSinPlan]);
  const cruces = useMemo(() => (st ? cruzar(st, lineas, visto) : []), [st, lineas, visto]);
  const pendientes = cruces.filter((c) => !c.gestion);
  const alertas = useMemo(() => avisos(cruces), [cruces]);
  const quiebres = alertas.filter((a) => a.nivel === 'quiebre').length;
  const nuevos = pendientes.filter((c) => c.nueva);

  /* aviso del navegador cuando entra un pedido nuevo que cruza (si la persona lo activó) */
  useEffect(() => {
    if (permiso !== 'granted') return;
    const frescos = nuevos.filter((c) => !avisadas.current.has(c.linea.id));
    if (!frescos.length) return;
    frescos.forEach((c) => avisadas.current.add(c.linea.id));
    const c0 = frescos[0]!;
    try {
      new Notification(frescos.some((c) => c.resultado === 'quiebre') ? 'Telas cortadas · QUIEBRE' : 'Telas cortadas · no cortar', {
        body: `${frescos.length === 1 ? `${c0.linea.orden}: ${c0.corte.producto}` : `${frescos.length} pedidos nuevos cruzan con cortes en stock`}`,
      });
    } catch {
      /* el navegador no lo permite */
    }
  }, [nuevos, permiso]);

  const usar = (c: Cruce) =>
    mutar((s) => {
      const corte = s.cortes.find((x) => x.id === c.corte.id);
      if (!corte || c.cubre <= 0) return;
      corte.cantidad = Math.max(0, corte.cantidad - c.cubre);
      s.gestion[String(c.linea.id)] = { accion: 'usado', qty: c.cubre, corte: corte.id, por: '', en: new Date().toISOString() };
    });
  const descartar = (c: Cruce) => mutar((s) => void (s.gestion[String(c.linea.id)] = { accion: 'descartado', qty: 0, corte: c.corte.id, por: '', en: new Date().toISOString() }));
  const deshacer = (c: Cruce) =>
    mutar((s) => {
      const g = s.gestion[String(c.linea.id)];
      if (g?.accion === 'usado') {
        const corte = s.cortes.find((x) => x.id === g.corte);
        if (corte) corte.cantidad += g.qty;
      }
      delete s.gestion[String(c.linea.id)];
    });

  /** Para el arranque: lo que ya estaba en producción (el corte ya se hizo) se saca de los avisos de una vez, sin tocar el stock. */
  const descartarTodos = () => {
    const lista = pendientes;
    if (!lista.length || !window.confirm(`¿Dejar los ${lista.length} pedidos sin gestionar como «se corta de nuevo»? Salen de los avisos y el stock no cambia.`)) return;
    mutar((s) => {
      for (const c of lista) s.gestion[String(c.linea.id)] = { accion: 'descartado', qty: 0, corte: c.corte.id, por: '', en: new Date().toISOString() };
    });
  };

  const marcarVisto = () => {
    const v = ahoraOdoo();
    setVisto(v);
    try {
      localStorage.setItem(KEY_VISTO, v);
    } catch {
      /* sin localStorage */
    }
  };

  const pedidosPorCorte = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of pendientes) m.set(c.corte.id, (m.get(c.corte.id) ?? 0) + c.pendiente);
    return m;
  }, [pendientes]);

  const filas = useMemo(() => {
    if (!st) return [];
    const b = normNombre(buscar);
    return st.cortes.filter((c) => {
      if (b && !normNombre(`${c.producto} ${c.tela}`).includes(b)) return false;
      if (filtro === 'pedidos') return pedidosPorCorte.has(c.id);
      if (filtro === 'cantidad') return c.cantidad > 0;
      if (filtro === 'sin-odoo') return c.estado !== 'ok';
      return true;
    });
  }, [st, buscar, filtro, pedidosPorCorte]);

  if (!st) {
    return guardado === 'error' ? (
      <p className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">No se pudo cargar el tab. Recargá la página.</p>
    ) : (
      <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
    );
  }

  const totalCortes = st.cortes.reduce((a, c) => a + c.cantidad, 0);
  const modelos = st.cortes.filter((c) => c.cantidad > 0).length;
  const guardadoTxt: Record<Guardado, [string, string]> = {
    cargando: ['', ''],
    ok: ['Guardado', 'text-status-green'],
    pendiente: ['Guardando…', 'text-slate-400'],
    guardando: ['Guardando…', 'text-slate-400'],
    local: ['Guardado solo en este navegador', 'text-status-yellow'],
    conflicto: ['Cambios sin guardar', 'text-status-red'],
    error: ['No se pudo guardar', 'text-status-red'],
  };
  const visibles = cruces.filter((c) => verGestion || !c.gestion);

  return (
    <div className="flex flex-col gap-6">
      {guardado === 'local' && (
        <p className="rounded border border-status-yellow/40 bg-status-yellow/10 p-3 text-sm text-slate-200">
          Falta crear la tabla en Supabase (docs/telas-corte-schema.sql): mientras tanto lo que cargues queda solo en este navegador y no lo ve nadie más.
        </p>
      )}
      {guardado === 'conflicto' && (
        <p className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">
          Otra persona guardó cambios mientras tenías la pantalla abierta y lo último que hiciste no se guardó para no pisarlos.{' '}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Recargar
          </button>
        </p>
      )}
      {q.isError && <p className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">No se pudo leer Odoo: {(q.error as Error).message}</p>}

      {/* avisos */}
      <section className={`rounded-lg border p-4 ${quiebres ? 'border-status-red/50 bg-status-red/10' : alertas.length ? 'border-status-green/40 bg-status-green/10' : 'border-slate-800 bg-slate-900'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            {alertas.length ? `${alertas.length} aviso${alertas.length === 1 ? '' : 's'}${quiebres ? ` · ${quiebres} quiebre${quiebres === 1 ? '' : 's'}` : ''}` : 'Sin avisos: ningún pedido nuevo cruza con los cortes en stock'}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {nuevos.length > 0 && (
              <Btn onClick={marcarVisto} title="Saca la marca «NUEVO» de los pedidos que ya viste.">
                Marcar {nuevos.length} como vistos
              </Btn>
            )}
            {permiso === 'default' && typeof Notification !== 'undefined' && (
              <Btn
                title="El navegador te avisa cuando entra un pedido nuevo que cruza con un corte. Funciona con la pestaña abierta."
                onClick={() => void Notification.requestPermission().then(setPermiso)}
              >
                Activar avisos del navegador
              </Btn>
            )}
            {permiso === 'granted' && <span className="text-xs text-status-green">Avisos del navegador activados</span>}
          </div>
        </div>
        {alertas.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {alertas.map((a, i) => (
              <li key={i} className={a.nivel === 'quiebre' ? 'font-semibold text-status-red' : a.nivel === 'ultimo' ? 'text-status-yellow' : 'text-status-green'}>
                {a.texto}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Cortes en stock" value={totalCortes} hint="Suma de la columna Cantidad de la lista de abajo" />
        <Kpi label="Modelos con corte" value={modelos} hint="Productos de la lista con al menos 1 corte" />
        <Kpi label="Pedidos que cruzan" value={pendientes.length} hint="Líneas de venta sin gestionar que coinciden con la lista" tono="warn" />
        <Kpi label="Quiebres" value={quiebres} hint="Productos donde los pedidos piden más de lo que hay" tono="bad" />
      </div>

      {/* pedidos que cruzan */}
      <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">Pedidos de venta que cruzan con cortes en stock</h3>
            <p className="max-w-3xl text-xs text-slate-500">
              Se leen de Odoo (solo lectura): líneas de sillones recién ingresadas y sin entregar, con la orden de fabricación todavía sin planificar (fecha 2100) o sin generar, cuya descripción empieza con el nombre del producto de la lista. «Usar el corte» descuenta del
              stock y deja el pedido como gestionado; «Cortar de nuevo» lo saca de los avisos sin tocar el stock. Si el stock no alcanza para todos, se cubre primero al pedido
              más viejo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
            <span className="flex items-center gap-1.5">
              Ingresados en los últimos
              {DIAS.map((d) => (
                <Btn key={d} on={dias === d} onClick={() => setDias(d)} className="!px-2 !py-1">
                  {d} d
                </Btn>
              ))}
            </span>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={conCotiz} onChange={(e) => setConCotiz(e.target.checked)} className="h-4 w-4 rounded border-slate-600 bg-slate-950" />
              Incluir cotizaciones
            </label>
            <label className="flex items-center gap-1.5" title="Desactivado, también muestra los pedidos cuya orden de fabricación ya tiene fecha real: el corte ya está programado.">
              <input type="checkbox" checked={soloSinPlan} onChange={(e) => setSoloSinPlan(e.target.checked)} className="h-4 w-4 rounded border-slate-600 bg-slate-950" />
              Solo sin planificar (2100)
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={verGestion} onChange={(e) => setVerGestion(e.target.checked)} className="h-4 w-4 rounded border-slate-600 bg-slate-950" />
              Ver gestionados
            </label>
            {pendientes.length > 1 && (
              <Btn onClick={descartarTodos} title="Para cuando los pedidos ya estaban en producción y el corte ya se hizo: los saca de los avisos sin tocar el stock.">
                Descartar los {pendientes.length} pendientes
              </Btn>
            )}
            <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
          </div>
        </div>
        {q.isLoading && !q.data ? (
          <div className="h-32 animate-pulse-slow bg-slate-800/40" />
        ) : visibles.length === 0 ? (
          <p className="p-4 text-sm text-slate-400">No hay pedidos {verGestion ? '' : 'sin gestionar '}que crucen con la lista en los últimos {dias} días.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950/50 text-xs text-slate-400">
                <tr>
                  <th className={th} title="Número del pedido en Odoo. Cotización = todavía no confirmado.">Pedido</th>
                  <th className={th}>Cliente</th>
                  <th className={th} title="Cuándo se cargó la línea en Odoo (hora argentina).">Ingresó</th>
                  <th className={th} title="Producto de la lista de cortes con el que cruza la línea.">Modelo y tela</th>
                  <th className={th} title="Fecha planificada de la orden de fabricación de este pedido. Sin planificar = Odoo la deja con fecha 01/01/2100: el corte todavía no está programado. Sin orden = Odoo todavía no la generó.">Fecha planificada</th>
                  <th className={`${th} text-right`} title="Pedido − entregado de la línea.">Pide</th>
                  <th className={`${th} text-right`} title="Cortes que hay hoy en stock de ese producto.">En stock</th>
                  <th className={th} title="Cubierto: el stock alcanza. Parcial: alcanza para una parte. Quiebre: no queda corte, hay que cortar.">Resultado</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {visibles.map((c) => (
                  <tr key={c.linea.id} className={`border-t border-slate-800/60 ${c.gestion ? 'opacity-60' : c.resultado === 'quiebre' ? 'bg-status-red/5' : ''}`}>
                    <td className={`${td} whitespace-nowrap`}>
                      <b>{c.linea.orden}</b>
                      {c.linea.estado === 'draft' && <span className="ml-1.5 rounded bg-slate-700 px-1 text-[10px] text-slate-100">Cotización</span>}
                      {c.nueva && !c.gestion && <span className="ml-1.5 rounded bg-brand-500 px-1 text-[10px] font-semibold text-white">NUEVO</span>}
                    </td>
                    <td className={td}>{c.linea.cliente}</td>
                    <td className={`${td} whitespace-nowrap text-slate-400`}>{fechaAr(c.linea.creada)}</td>
                    <td className={td}>{c.corte.producto}</td>
                    <td className={`${td} whitespace-nowrap`} title={c.linea.ordenes.join(', ') || 'Sin orden de fabricación'}>
                      {c.linea.planificada === null ? (
                        <span className="text-slate-500">Sin orden</span>
                      ) : c.linea.planificada === SIN_PLANIFICAR ? (
                        <span className="font-semibold text-status-yellow">Sin planificar · 01/01/2100</span>
                      ) : (
                        <span className="text-slate-300">{c.linea.planificada.split('-').reverse().join('/')}</span>
                      )}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{c.pendiente}</td>
                    <td className={`${td} text-right tabular-nums`}>{c.enStock}</td>
                    <td className={td}>
                      {c.gestion ? (
                        <span className="text-xs text-slate-400" title={`${c.gestion.por || 'Alguien'} · ${c.gestion.en.slice(0, 16).replace('T', ' ')}`}>
                          {c.gestion.accion === 'usado' ? `Usó ${c.gestion.qty} corte${c.gestion.qty === 1 ? '' : 's'}` : 'Se corta de nuevo'}
                        </span>
                      ) : c.resultado === 'cubierto' ? (
                        <span className="font-semibold text-status-green">No cortar</span>
                      ) : c.resultado === 'parcial' ? (
                        <span className="font-semibold text-status-yellow">Cubre {c.cubre} de {c.pendiente}</span>
                      ) : (
                        <span className="font-semibold text-status-red">Quiebre · cortar</span>
                      )}
                    </td>
                    <td className={`${td} whitespace-nowrap text-right`}>
                      {c.gestion ? (
                        <Btn onClick={() => deshacer(c)}>Deshacer</Btn>
                      ) : (
                        <span className="flex justify-end gap-1.5">
                          <Btn on disabled={c.cubre <= 0} onClick={() => usar(c)} title={c.cubre > 0 ? `Descuenta ${c.cubre} del stock de cortes` : 'No queda corte en stock'}>
                            Usar el corte
                          </Btn>
                          <Btn onClick={() => descartar(c)} title="Se corta tela nueva: el pedido sale de los avisos y el stock no cambia.">
                            Cortar de nuevo
                          </Btn>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* lista de cortes */}
      <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">Cortes de tela en stock</h3>
            <p className="text-xs text-slate-500">
              Lista de la planilla «Sillones» (modelos archivados, que hace mucho no salen o que no existen en Odoo). La cantidad se edita acá y queda guardada para todos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${inputCls} w-56`} placeholder="Buscar modelo o tela…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            <select className={inputCls} value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
              <option value="todos">Todos</option>
              <option value="pedidos">Con pedidos pendientes</option>
              <option value="cantidad">Con corte en stock</option>
              <option value="sin-odoo">Con algo que no está en Odoo</option>
            </select>
            <span className={`text-xs ${guardadoTxt[guardado][1]}`}>{guardadoTxt[guardado][0]}</span>
          </div>
        </div>
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-950 text-xs text-slate-400">
              <tr>
                <th className={th} title="Nombre del producto como figura en Odoo: MODELO - TELA.">Producto</th>
                <th className={th}>Tela</th>
                <th className={`${th} text-right`} title="Cortes (juegos de tela ya cortada) que hay en stock.">Cantidad</th>
                <th className={`${th} text-right`} title="Lo que piden los pedidos sin gestionar de este producto.">Pedidos</th>
                <th className={th} title="Estado que traía la planilla: si el producto y la tela existen en Odoo.">En Odoo</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {filas.map((c) => {
                const ped = pedidosPorCorte.get(c.id) ?? 0;
                return (
                  <tr key={c.id} className="border-t border-slate-800/60">
                    <td className={td}>{c.producto}</td>
                    <td className={`${td} text-slate-400`}>{c.tela}</td>
                    <td className={`${td} text-right`}>
                      <NumCelda value={c.cantidad} onCommit={(v) => mutar((s) => void (s.cortes.find((x) => x.id === c.id)!.cantidad = v))} />
                    </td>
                    <td className={`${td} text-right tabular-nums ${ped > c.cantidad ? 'font-semibold text-status-red' : ped ? 'font-semibold text-status-green' : 'text-slate-500'}`}>{ped || '·'}</td>
                    <td className={`${td} text-xs ${c.estado === 'ok' ? 'text-slate-400' : 'text-status-yellow'}`} title={c.nota || undefined}>
                      {ESTADO_TXT[c.estado]}
                    </td>
                    <td className={`${td} text-right`}>
                      <Btn
                        peligro
                        className="!px-2 !py-0.5 !text-xs"
                        onClick={() => window.confirm(`¿Sacar «${c.producto}» de la lista?`) && mutar((s) => void (s.cortes = s.cortes.filter((x) => x.id !== c.id)))}
                      >
                        Quitar
                      </Btn>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <form
          className="flex flex-wrap items-end gap-2 border-t border-slate-800 p-4 text-xs text-slate-400"
          onSubmit={(e) => {
            e.preventDefault();
            const producto = nuevo.producto.trim();
            if (!producto) return;
            mutar((s) => void s.cortes.push({ id: `n${Date.now()}`, producto, tela: nuevo.tela.trim(), cantidad: Math.max(0, Math.floor(+nuevo.cantidad || 0)), estado: 'ok', nota: '' } satisfies CorteTela));
            setNuevo({ producto: '', tela: '', cantidad: '1' });
          }}
        >
          <label className="flex flex-col gap-1">
            Producto (como en Odoo: MODELO - TELA)
            <input className={`${inputCls} w-96`} value={nuevo.producto} onChange={(e) => setNuevo({ ...nuevo, producto: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            Tela
            <input className={`${inputCls} w-44`} value={nuevo.tela} onChange={(e) => setNuevo({ ...nuevo, tela: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            Cantidad
            <input type="number" min={0} className={`${inputCls} w-20`} value={nuevo.cantidad} onChange={(e) => setNuevo({ ...nuevo, cantidad: e.target.value })} />
          </label>
          <Btn on type="submit">
            Agregar corte
          </Btn>
        </form>
      </section>
    </div>
  );
}

export default function TelasCortadasApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
