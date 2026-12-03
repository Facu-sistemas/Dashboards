import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { useChartTheme } from '@/components/shared/useChartTheme';
import LastUpdated from '@/components/shared/LastUpdated';
import { monthLabel } from './ProductPriceChart';

interface Point { month: string; cost: number; source: 'fabricacion' | 'arrastrado'; min?: number; max?: number; qty?: number; count?: number }
interface Detail { month: string; date: string; moName: string; qty: number; unitCost: number }
interface Trend { productId: number; productName: string; hasHistory: boolean; currentCost: number; points: Point[]; details: Detail[] }
interface Page { items: { id: number; name: string; currentCost: number }[]; total: number }

const fullFmt = new Intl.DateTimeFormat('es-AR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** "Dic 2026" a partir de "2026-12" (monthLabel ya trae el año corto, no sirve para sumarle el año completo). */
function fullMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const t = fullFmt.format(new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, 1))).replace('.', '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Color de una variación de costo: subir es malo (ámbar → rojo según magnitud), bajar es bueno (verde, más fuerte cuanto más baja). */
function varClass(v: number | null): string {
  if (v === null) return 'bg-sky-500/15 text-sky-500';
  const a = Math.abs(v);
  if (a < 0.05) return 'bg-slate-500/10 text-slate-500';
  if (v > 0) return a >= 15 ? 'bg-red-500/25 text-red-500 font-semibold' : a >= 5 ? 'bg-orange-500/20 text-orange-500 font-semibold' : 'bg-amber-500/15 text-amber-500';
  return a >= 15 ? 'bg-emerald-500/25 text-emerald-500 font-semibold' : a >= 5 ? 'bg-emerald-500/20 text-emerald-500 font-semibold' : 'bg-emerald-500/10 text-emerald-500';
}
const varText = (v: number | null) => (v === null ? 'Nuevo' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`);
function VarChip({ v }: { v: number | null }) {
  return <span className={`inline-block min-w-[4.5rem] rounded-full px-2 py-0.5 text-center text-xs tabular-nums ${varClass(v)}`}>{varText(v)}</span>;
}

const PAGE_SIZE = 20;
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const dateFmt = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
const SOURCE_LABELS = { fabricacion: 'Fabricado ese mes (promedio ponderado)', arrastrado: 'Arrastrado (sin fabricación ese mes)' };

function ProductPicker({ selectedId, onSelect, onUpdated }: { selectedId: number | null; onSelect: (id: number, name: string) => void; onUpdated: (t: number) => void }) {
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => { setQ(input.trim()); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [input]);
  const query = useApiQuery<Page>(['products-cost', q, page], `/api/products-cost?${new URLSearchParams({ q, limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) })}`);
  useEffect(() => { if (query.dataUpdatedAt) onUpdated(query.dataUpdatedAt); }, [query.dataUpdatedAt, onUpdated]);
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4 lg:sticky lg:top-4 lg:self-start">
      <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Buscar producto por nombre..." className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none" />
      <div className="max-h-[calc(100vh-13rem)] min-h-[16rem] overflow-y-auto rounded border border-slate-800">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-slate-900">
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pl-3 pr-2 font-medium">Producto</th>
              <th className="py-2 pr-3 font-medium" title="Costo estándar vigente hoy en Odoo (Costo del producto de la lista de materiales)">Costo actual</th>
            </tr>
          </thead>
          <tbody>
            {query.isLoading ? <tr><td colSpan={2} className="py-6 text-center text-slate-500">Cargando…</td></tr>
              : items.length === 0 ? <tr><td colSpan={2} className="py-6 text-center text-slate-500">Sin resultados.</td></tr>
              : items.map((p) => (
                <tr key={p.id} onClick={() => onSelect(p.id, p.name)} className={`cursor-pointer border-b border-slate-800/60 last:border-0 hover:bg-slate-800/60 ${selectedId === p.id ? 'bg-brand-500/10' : ''}`}>
                  <td className="py-2 pl-3 pr-2 text-slate-200">{p.name}</td>
                  <td className="py-2 pr-3 text-slate-300">{money.format(p.currentCost)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{total} productos fabricados</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40">Anterior</button>
          <span>Página {page + 1} de {pages}</span>
          <button type="button" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} className="rounded border border-slate-700 px-2 py-1 disabled:opacity-40">Siguiente</button>
        </div>
      </div>
    </div>
  );
}

function CostChart({ points, currentCost, onSelectMonth }: { points: Point[]; currentCost: number; onSelectMonth: (m: string) => void }) {
  const th = useChartTheme();
  const color = { fabricacion: th.primary, arrastrado: th.axis };
  const data = points.map((p) => ({ ...p, label: monthLabel(p.month), range: p.min != null && p.max != null ? [p.min, p.max] : undefined }));
  return (
    <ResponsiveContainer width="100%" height={340}>
      <ComposedChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={th.grid} />
        <XAxis dataKey="label" stroke={th.axis} fontSize={12} />
        <YAxis stroke={th.axis} fontSize={12} tickFormatter={(v) => money.format(v)} width={90} domain={['auto', 'auto']} />
        <Tooltip content={({ active, payload }) => {
          const r = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
          if (!r) return null;
          return (
            <div style={{ background: th.tooltipBg, border: `1px solid ${th.tooltipBorder}`, borderRadius: 8, padding: '8px 12px', color: th.tooltipText, fontSize: 12, lineHeight: 1.5 }}>
              <p style={{ fontWeight: 600 }}>{fullMonth(r.month)}</p>
              <p>{SOURCE_LABELS[r.source]}</p>
              <p style={{ fontWeight: 600, marginTop: 2 }}>{money.format(r.cost)}</p>
              {r.range && <p style={{ color: th.axisSecondary }}>Rango: {money.format(r.range[0]!)} – {money.format(r.range[1]!)}</p>}
              {r.count ? <p style={{ color: th.axisSecondary }}>{r.qty} u. en {r.count} orden{r.count === 1 ? '' : 'es'} · click para ver el detalle</p> : null}
            </div>
          );
        }} />
        <Legend payload={[
          ...(Object.keys(SOURCE_LABELS) as (keyof typeof SOURCE_LABELS)[]).map((s) => ({ value: SOURCE_LABELS[s], type: 'square' as const, color: color[s] })),
          { value: 'Costo actual en Odoo (línea punteada)', type: 'line' as const, color: th.secondary },
        ]} />
        <Area dataKey="range" stroke="none" fill={th.secondary} fillOpacity={0.15} isAnimationActive={false} legendType="none" />
        <Bar dataKey="cost" name="Costo" radius={[4, 4, 0, 0]} isAnimationActive={false} onClick={(_, i) => { const r = data[i]; if (r?.count) onSelectMonth(r.month); }}>
          {data.map((d, i) => <Cell key={i} fill={color[d.source]} cursor={d.count ? 'pointer' : 'default'} />)}
        </Bar>
        <ReferenceLine y={currentCost} stroke={th.secondary} strokeDasharray="5 4" />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function DetailModal({ name, month, rows, onClose }: { name: string; month: string; rows: Detail[]; onClose: () => void }) {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const qty = sorted.reduce((a, r) => a + r.qty, 0);
  const avg = qty ? sorted.reduce((a, r) => a + r.unitCost * r.qty, 0) / qty : 0;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="max-h-[80vh] w-full max-w-xl overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-medium text-slate-100">{name}</h3>
            <p className="text-sm text-slate-500">{fullMonth(month)} — {sorted.length} orden{sorted.length === 1 ? '' : 'es'} de fabricación</p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-300" aria-label="Cerrar">✕</button>
        </div>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-medium">Orden</th><th className="py-2 pr-3 font-medium">Fecha</th>
              <th className="py-2 pr-3 text-right font-medium">Cant.</th><th className="py-2 text-right font-medium" title="Valor de la capa de stock ÷ cantidad: costo al que entró el producto terminado">Costo unit.</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={i} className="border-b border-slate-800/60 last:border-0">
                <td className="py-1.5 pr-3 text-slate-300">{r.moName}</td>
                <td className="py-1.5 pr-3 text-slate-500">{dateFmt.format(new Date(r.date))}</td>
                <td className="py-1.5 pr-3 text-right text-slate-400">{r.qty}</td>
                <td className="py-1.5 text-right text-slate-200">{money.format(r.unitCost)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3} className="pt-2 text-right text-xs uppercase tracking-wide text-slate-500">Promedio ponderado</td><td className="pt-2 text-right font-medium text-slate-100">{money.format(avg)}</td></tr></tfoot>
        </table>
      </div>
    </div>
  );
}

function MonthTable({ points, onSelectMonth }: { points: Point[]; onSelectMonth: (m: string) => void }) {
  const rows = points.map((p, i) => ({ p, prev: i > 0 ? points[i - 1]!.cost : null })).reverse();
  const th = 'py-2 pr-3 font-medium';
  return (
    <div className="overflow-x-auto rounded border border-slate-800">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className={`${th} pl-3`} title="Mes calendario según la fecha en que se terminó cada orden de fabricación">Mes</th>
            <th className={`${th} text-right`} title="Promedio ponderado por cantidad del costo unitario al que entró el producto terminado al stock en las órdenes de fabricación de ese mes. Si no se fabricó, es el último valor conocido">Costo promedio</th>
            <th className={`${th} text-right`} title="Costo del mes respecto del mes anterior">Var. vs mes anterior</th>
            <th className={`${th} text-right`} title="Costo unitario de la orden más barata y de la más cara del mes (solo si hubo más de una con distinto costo)">Mín – Máx</th>
            <th className={`${th} text-right`} title="Unidades terminadas en las órdenes de fabricación del mes">Unidades</th>
            <th className={`${th} text-right`} title="Cantidad de órdenes de fabricación que entran en el promedio. Click en la fila para verlas">Órdenes</th>
            <th className={th} title="Fabricado: hubo órdenes ese mes. Arrastrado: no se fabricó, se repite el último costo conocido">Origen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ p, prev }) => {
            const v = prev ? (p.cost / prev - 1) * 100 : null;
            return (
              <tr key={p.month} onClick={() => p.count && onSelectMonth(p.month)} className={`border-b border-slate-800/60 last:border-0 ${p.count ? 'cursor-pointer hover:bg-slate-800/60' : 'text-slate-500'}`}>
                <td className="py-1.5 pl-3 pr-3 text-slate-300">{fullMonth(p.month)}</td>
                <td className={`py-1.5 pr-3 text-right ${p.count ? 'font-semibold text-slate-100' : 'text-slate-500'}`}>{money.format(p.cost)}</td>
                <td className="py-1.5 pr-3 text-right">{v === null ? <span className="text-slate-500">—</span> : <VarChip v={v} />}</td>
                <td className="py-1.5 pr-3 text-right text-slate-400">{p.min != null && p.max != null ? `${money.format(p.min)} – ${money.format(p.max)}` : '—'}</td>
                <td className="py-1.5 pr-3 text-right text-slate-400">{p.qty ?? '—'}</td>
                <td className="py-1.5 pr-3 text-right text-slate-400">{p.count ?? '—'}</td>
                <td className="py-1.5 pr-3"><span className={`rounded-full px-2 py-0.5 text-xs ${p.source === 'fabricacion' ? 'bg-brand-500/15 text-brand-500' : 'bg-slate-500/10 text-slate-500'}`}>{p.source === 'fabricacion' ? 'Fabricado' : 'Arrastrado'}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (this.state.error) {
      return (
        <div className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          <p>Se rompió el tab Costos: {this.state.error.message}</p>
          <button type="button" className="mt-2 rounded border border-red-800 px-2 py-1" onClick={() => this.setState({ error: null })}>Reintentar</button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface Movement { id: number; name: string; lastMonth: string; lastCost: number; lastQty: number; prevMonth: string | null; prevCost: number | null; varPct: number | null; currentCost: number }
interface Movements { months: string[]; items: Movement[] }
const mLabel = (m: string) => fullMonth(m);
function lastMonths(n: number): string[] {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; });
}

function MovementsPanel({ selectedId, onSelect }: { selectedId: number | null; onSelect: (id: number, name: string) => void }) {
  const [soloCambio, setSoloCambio] = useState(true);
  const [mes, setMes] = useState('');
  const q = useApiQuery<Movements>(['product-cost-movements', mes], `/api/product-cost-movements${mes ? `?month=${mes}` : ''}`);
  const all = q.data?.items ?? [];
  const items = soloCambio ? all.filter((m) => m.varPct === null || Math.abs(m.varPct) >= 0.05) : all;
  const th = 'py-2 pr-3 font-medium';
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-200">Novedades de costo</h3>
          <p className="text-xs text-slate-500" title="Productos que se fabricaron en el mes elegido (por defecto este mes o el anterior). La variación compara el costo promedio del último mes fabricado contra el mes anterior en que se fabricó (mirando los últimos 6 meses). Click en una fila para ver su detalle abajo.">
            {mes ? `Productos fabricados en ${fullMonth(mes)}` : 'Productos fabricados este mes o el anterior'}, ordenados por variación. Click en una fila para ver el detalle abajo.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-400" title="Mes a mirar: muestra solo los productos que se fabricaron ese mes y los compara contra su fabricación anterior. 'Este mes y el anterior' es la vista de novedades recientes">
          Mes
          <select value={mes} onChange={(e) => setMes(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-brand-500 focus:outline-none">
            <option value="">Este mes y el anterior</option>
            {lastMonths(12).map((m) => <option key={m} value={m}>{fullMonth(m)}</option>)}
          </select>
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-400" title="Oculta los productos cuyo costo no cambió contra la fabricación anterior (los nuevos sin comparación se muestran siempre)">
          <input type="checkbox" checked={soloCambio} onChange={(e) => setSoloCambio(e.target.checked)} />
          Solo con cambio de costo
        </label>
      </div>
      <div className="max-h-80 overflow-auto rounded border border-slate-800">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-slate-900">
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className={`${th} pl-3`}>Producto</th>
              <th className={`${th} text-right`} title="Costo promedio ponderado del último mes en que se fabricó (capas de valoración de las órdenes de fabricación)">Último costo</th>
              <th className={th} title="Mes de ese último costo">Mes</th>
              <th className={`${th} text-right`} title="Costo promedio del mes anterior en que se fabricó, que puede ser de hace varios meses">Costo anterior</th>
              <th className={th} title="Mes del costo anterior">Mes ant.</th>
              <th className={`${th} text-right`} title="Último costo ÷ costo anterior − 1">Variación</th>
              <th className={`${th} text-right`} title="Unidades terminadas en el último mes fabricado">Unidades</th>
              <th className={`${th} text-right`} title="Costo estándar vigente hoy en Odoo (Costo del producto de la lista de materiales). Si difiere del último costo, la lista cambió después de la última fabricación">Costo actual Odoo</th>
            </tr>
          </thead>
          <tbody>
            {q.isLoading ? <tr><td colSpan={8} className="py-6 text-center text-slate-500">Cargando…</td></tr>
              : q.isError ? <tr><td colSpan={8} className="py-6 text-center text-red-400">No se pudieron cargar las novedades.</td></tr>
              : items.length === 0 ? <tr><td colSpan={8} className="py-6 text-center text-slate-500">Sin novedades.</td></tr>
              : items.map((m) => (
                <tr key={m.id} onClick={() => onSelect(m.id, m.name)} className={`cursor-pointer border-b border-slate-800/60 last:border-0 hover:bg-slate-800/60 ${selectedId === m.id ? 'bg-brand-500/10' : ''}`}>
                  <td className="py-1.5 pl-3 pr-3 text-slate-200">{m.name}</td>
                  <td className="py-1.5 pr-3 text-right font-semibold text-slate-100">{money.format(m.lastCost)}</td>
                  <td className="py-1.5 pr-3 text-slate-500">{mLabel(m.lastMonth)}</td>
                  <td className="py-1.5 pr-3 text-right text-slate-400">{m.prevCost !== null ? money.format(m.prevCost) : '—'}</td>
                  <td className="py-1.5 pr-3 text-slate-500">{m.prevMonth ? mLabel(m.prevMonth) : '—'}</td>
                  <td className="py-1.5 pr-3 text-right"><VarChip v={m.varPct} /></td>
                  <td className="py-1.5 pr-3 text-right text-slate-400">{Math.round(m.lastQty)}</td>
                  <td className="py-1.5 pr-3 text-right text-slate-400">{money.format(m.currentCost)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">{items.length} de {all.length} productos{q.data ? ` · ventana ${mLabel(q.data.months[0]!)} a ${mLabel(q.data.months[q.data.months.length - 1]!)}` : ''}</p>
    </section>
  );
}

/** Fuerza a releer todo desde Odoo: el server descarta su caché y se refrescan las consultas del tab (novedades, buscador y detalle). */
function SyncButton() {
  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function sincronizar() {
    setSincronizando(true);
    setError(null);
    try {
      const res = await fetch('/api/product-cost-sync', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('No se pudo sincronizar con Odoo.');
      await Promise.all(['product-cost-movements', 'products-cost', 'product-cost-trend'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      {error && <p className="text-xs text-red-400">{error}</p>}
      <button
        type="button"
        onClick={sincronizar}
        disabled={sincronizando}
        title="Descarta lo que el servidor tenía guardado de Odoo y vuelve a traer las órdenes de fabricación y los costos actuales. Útil si fabricaron o cambiaron un costo hace instantes"
        className="flex min-w-[10.5rem] items-center justify-center gap-1.5 whitespace-nowrap rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center overflow-hidden">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`}>
            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
            <path d="M16 16h5v5" />
          </svg>
        </span>
        {sincronizando ? 'Sincronizando…' : 'Forzar sincronización'}
      </button>
    </div>
  );
}

function Inner() {
  const [sel, setSel] = useState<{ id: number; name: string } | null>(null);
  const [listAt, setListAt] = useState(0);
  const [month, setMonth] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const pick = (id: number, name: string) => {
    setSel({ id, name });
    setMonth(null);
    detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const trend = useApiQuery<Trend>(['product-cost-trend', sel?.id ?? null], sel ? `/api/product-cost-trend?product_id=${sel.id}` : '', { enabled: sel !== null });
  const pts = trend.data?.points ?? [];
  const first = pts[0]?.cost;
  const last = pts[pts.length - 1]?.cost;
  const varPct = first && last ? (last / first - 1) * 100 : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-4"><LastUpdated dataUpdatedAt={trend.dataUpdatedAt || listAt} /><SyncButton /></div>
      <MovementsPanel selectedId={sel?.id ?? null} onSelect={pick} />
      <div ref={detailRef} className="grid grid-cols-1 gap-6 scroll-mt-4 lg:grid-cols-[360px_1fr]">
        <ProductPicker selectedId={sel?.id ?? null} onSelect={(id, name) => pick(id, name)} onUpdated={setListAt} />
        <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
          {!sel ? <p className="py-16 text-center text-sm text-slate-500">Elegí un producto de la lista para ver su costo mes a mes.</p>
            : trend.isLoading ? <div className="h-[320px] w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
            : trend.isError ? <p className="text-sm text-red-400">No se pudo cargar el costo de {sel.name}.</p>
            : !trend.data?.hasHistory ? <div className="py-16 text-center"><p className="text-slate-200">{sel.name}</p><p className="mt-1 text-sm text-slate-500">Sin historial — nunca se fabricó una orden de este producto.</p></div>
            : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <h3 className="text-sm font-medium text-slate-300">{sel.name}</h3>
                  <div className="flex gap-6 text-right text-xs text-slate-500">
                    <div title="Costo estándar vigente hoy en Odoo = 'Costo del producto' de la lista de materiales"><p>Costo actual (Odoo)</p><p className="text-base font-semibold text-slate-100">{money.format(trend.data.currentCost)}</p></div>
                    {varPct !== null && <div title={`Del primer al último mes del gráfico (${pts.length} meses)`}><p>Variación en {pts.length} meses</p><p className="mt-0.5"><span className={`inline-block rounded-full px-3 py-0.5 text-base tabular-nums ${varClass(varPct)}`}>{varText(varPct)}</span></p></div>}
                  </div>
                </div>
                <CostChart points={pts} currentCost={trend.data.currentCost} onSelectMonth={setMonth} />
                <MonthTable points={pts} onSelectMonth={setMonth} />
              </>
            )}
        </section>
      </div>
      {month && sel && trend.data && <DetailModal name={sel.name} month={month} rows={trend.data.details.filter((d) => d.month === month)} onClose={() => setMonth(null)} />}
    </div>
  );
}

export default function CostosApp() {
  return <QueryProvider><Boundary><Inner /></Boundary></QueryProvider>;
}
