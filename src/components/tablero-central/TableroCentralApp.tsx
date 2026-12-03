import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import Tip from '@/components/shared/Tip';
import { AREAS_TABLERO, INDICADORES, type Indicador } from '@/lib/tablero-central/catalogo';
import { ETIQUETA, desvio, estadoDe, formatearValor, type Estado } from '@/lib/tablero-central/semaforo';
import type { ValoresMes } from '@/lib/tablero-central/calcular';

interface Respuesta {
  mes: string;
  mesActual: string;
  enVivo: boolean;
  valores: ValoresMes;
  fotosDisponible: boolean;
  cierres: { mes: string; datos: ValoresMes; cerradoEn: string; automatico: boolean }[];
}

const CLASE: Record<Estado, { punto: string; texto: string; borde: string; barra: string }> = {
  verde: { punto: 'bg-status-green', texto: 'text-status-green', borde: 'border-status-green/40', barra: 'bg-status-green' },
  amarillo: { punto: 'bg-status-yellow', texto: 'text-status-yellow', borde: 'border-status-yellow/40', barra: 'bg-status-yellow' },
  rojo: { punto: 'bg-status-red', texto: 'text-status-red', borde: 'border-status-red/40', barra: 'bg-status-red' },
  'sin-dato': { punto: 'bg-slate-600', texto: 'text-slate-500', borde: 'border-slate-800', barra: 'bg-slate-600' },
};
const TIPO: Record<Indicador['tipo'], { letra: string; nombre: string }> = {
  q: { letra: 'Q', nombre: 'Calidad' },
  c: { letra: 'C', nombre: 'Costo' },
  d: { letra: 'D', nombre: 'Entrega' },
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

function hoverDe(ind: Indicador, valor: number | null, detalle?: string): string {
  const l = [
    `${ind.nombre} — ${ind.descripcion || ind.sector}`,
    `Cómo se calcula: ${ind.formula}`,
    `Fuente: ${ind.fuenteDato}`,
    `Objetivo: ${ind.direccion === '+' ? 'al menos' : 'hasta'} ${formatearValor(ind, ind.objetivo)} · alerta dentro del ${Math.round(ind.tolerancia * 100)}%`,
    `Frecuencia: ${ind.frecuencia} · Responsable: ${ind.responsable}`,
  ];
  if (detalle) l.push(`Cruce de este mes: ${detalle}`);
  if (valor == null) l.push(ind.resolver ? 'Este mes no hay dato para calcularlo.' : 'Todavía no está conectado a una fuente: se muestra "Sin dato".');
  if (ind.destino) l.push('Click para abrir el tablero con el detalle.');
  return l.join('\n');
}

function Sparkline({ puntos, color }: { puntos: (number | null)[]; color: string }) {
  const vals = puntos.filter((v): v is number => v != null);
  if (vals.length < 2) return null;
  const mn = Math.min(...vals);
  const mx = Math.max(...vals);
  const s = mx - mn || 1;
  const n = puntos.length;
  const pts = puntos
    .map((v, i) => (v == null ? null : `${((i / (n - 1)) * 100).toFixed(1)},${(30 - ((v - mn) / s) * 26).toFixed(1)}`))
    .filter(Boolean)
    .join(' ');
  return (
    <svg aria-hidden="true" width="84" height="32" viewBox="0 0 100 34" preserveAspectRatio="none" className="shrink-0 overflow-visible">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const COLOR_SVG: Record<Estado, string> = { verde: 'var(--status-green)', amarillo: 'var(--status-yellow)', rojo: 'var(--status-red)', 'sin-dato': 'var(--slate-500, #64748b)' };

function Tarjeta({ ind, valor, detalle, serie }: { ind: Indicador; valor: number | null; detalle?: string; serie: (number | null)[] }) {
  const estado = estadoDe(ind, valor, ind.objetivo);
  const c = CLASE[estado];
  const t = TIPO[ind.tipo];
  const llena = valor != null && ind.objetivo > 0 ? Math.min(100, (valor / (ind.objetivo * (ind.direccion === '+' ? 1 : 2))) * 100) : 0;
  const marca = ind.direccion === '+' ? 100 : 50;
  const cuerpo = (
    <div className={`flex h-full flex-col gap-3 rounded-xl border bg-slate-900/60 p-4 transition ${c.borde} ${ind.destino ? 'hover:bg-slate-900 hover:shadow-lg' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded bg-slate-800 text-[11px] font-bold text-slate-300" title={t.nombre}>
            {t.letra}
          </span>
          <span className="text-sm font-semibold leading-snug text-slate-100">{ind.nombre}</span>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold ${c.texto}`}>
          <span className={`h-2.5 w-2.5 rounded-full ${c.punto}`} />
          {ETIQUETA[estado]}
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className={`text-2xl font-bold tabular-nums ${valor == null ? 'text-slate-600' : 'text-slate-100'}`}>{valor == null ? '—' : formatearValor(ind, valor)}</div>
          <div className="mt-0.5 text-xs text-slate-500">
            Objetivo {ind.direccion === '+' ? '≥' : '≤'} {formatearValor(ind, ind.objetivo)}
            {valor != null && <span className={`ml-2 font-semibold ${c.texto}`}>{desvio(valor, ind.objetivo)}</span>}
          </div>
        </div>
        <Sparkline puntos={serie} color={COLOR_SVG[estado]} />
      </div>
      <div className="relative h-1.5 rounded-full bg-slate-800">
        <div className={`h-full rounded-full ${c.barra}`} style={{ width: `${llena}%` }} />
        {valor != null && <span className="absolute top-[-3px] h-3 w-0.5 bg-slate-300" style={{ left: `${marca}%` }} />}
      </div>
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>{ind.sector}</span>
        {ind.destino && <span className="font-semibold text-brand-400">Ver detalle →</span>}
      </div>
    </div>
  );
  return (
    <Tip text={hoverDe(ind, valor, detalle)} className="block">
      {ind.destino ? (
        <a href={ind.destino} className="block h-full">
          {cuerpo}
        </a>
      ) : (
        cuerpo
      )}
    </Tip>
  );
}

function Contenido() {
  const [mesPedido, setMesPedido] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<'todos' | Estado>('todos');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, error } = useApiQuery<Respuesta>(['tablero-central', mesPedido], `/api/tablero-central${mesPedido ? `?mes=${mesPedido}` : ''}`);

  const meses = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>([data.mesActual, ...data.cierres.map((c) => c.mes)]);
    return [...set].sort().reverse();
  }, [data]);

  const serieDe = (id: string): (number | null)[] => {
    if (!data) return [];
    const porMes = new Map(data.cierres.map((c) => [c.mes, c.datos[id]?.valor ?? null]));
    porMes.set(data.mes, data.valores[id]?.valor ?? null);
    return [...porMes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v).slice(-12);
  };

  const filas = useMemo(
    () =>
      INDICADORES.map((ind) => {
        const r = data?.valores[ind.id];
        const valor = r?.valor ?? null;
        return { ind, valor, detalle: r?.detalle, estado: estadoDe(ind, valor, ind.objetivo) };
      }),
    [data],
  );
  const conteo = { verde: 0, amarillo: 0, rojo: 0, 'sin-dato': 0 } as Record<Estado, number>;
  for (const f of filas) conteo[f.estado]++;
  const conDato = conteo.verde + conteo.amarillo + conteo.rojo;

  async function guardarFoto() {
    if (!data) return;
    setGuardando(true);
    setAviso(null);
    try {
      const res = await fetch('/api/tablero-central', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mes: data.mes }) });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'Error');
      setAviso(`Foto de ${nombreMes(data.mes)} guardada.`);
      await qc.invalidateQueries({ queryKey: ['tablero-central'] });
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  if (isLoading && !data) return <p className="text-sm text-slate-400">Calculando indicadores…</p>;
  if (error && !data) return <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudo cargar el tablero: {(error as Error).message}</p>;
  if (!data) return null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-slate-400">
          Período
          <select value={data.mes} onChange={(e) => setMesPedido(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
            {meses.map((m) => (
              <option key={m} value={m}>
                {nombreMes(m)}
                {m === data.mesActual ? ' (en curso)' : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          {(['todos', 'verde', 'amarillo', 'rojo', 'sin-dato'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFiltro(k)}
              aria-pressed={filtro === k}
              className={`rounded-full border px-3 py-1 ${filtro === k ? 'border-brand-500 bg-brand-500/15 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              {k === 'todos' ? `Todos (${filas.length})` : `${ETIQUETA[k]} (${conteo[k]})`}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs text-slate-500">
          <span>{data.enVivo ? 'En vivo desde Odoo y la web' : 'Foto guardada del cierre del mes'}</span>
          {data.fotosDisponible ? (
            <button type="button" onClick={guardarFoto} disabled={guardando} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-slate-100 disabled:opacity-50">
              {guardando ? 'Guardando…' : 'Guardar foto ahora'}
            </button>
          ) : (
            <span className="text-amber-400">Falta correr docs/tablero-central-schema.sql para guardar fotos</span>
          )}
        </div>
      </div>
      {aviso && <p className="text-sm text-slate-300">{aviso}</p>}

      <section className="grid gap-4 sm:grid-cols-4">
        {(['verde', 'amarillo', 'rojo', 'sin-dato'] as const).map((k) => (
          <div key={k} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className={`flex items-center gap-2 text-xs font-semibold ${CLASE[k].texto}`}>
              <span className={`h-2.5 w-2.5 rounded-full ${CLASE[k].punto}`} />
              {ETIQUETA[k]}
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums text-slate-100">{conteo[k]}</div>
            <div className="text-xs text-slate-500">{k === 'sin-dato' ? 'sin fuente conectada o sin dato del mes' : conDato ? `${Math.round((conteo[k] / conDato) * 100)}% de los que tienen dato` : ''}</div>
          </div>
        ))}
      </section>

      {AREAS_TABLERO.map((area) => {
        const delArea = filas.filter((f) => f.ind.area === area.id && (filtro === 'todos' || f.estado === filtro));
        if (!delArea.length) return null;
        const sectores = [...new Set(delArea.map((f) => f.ind.sector))];
        return (
          <section key={area.id} className="space-y-5">
            <h3 className="text-base font-semibold text-slate-100">{area.nombre}</h3>
            {sectores.map((sector) => (
              <div key={sector} className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{sector}</h4>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {delArea
                    .filter((f) => f.ind.sector === sector)
                    .map((f) => (
                      <Tarjeta key={f.ind.id} ind={f.ind} valor={f.valor} detalle={f.detalle} serie={serieDe(f.ind.id)} />
                    ))}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export default function TableroCentralApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
