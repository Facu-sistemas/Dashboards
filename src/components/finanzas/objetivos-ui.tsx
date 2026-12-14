import { useState, type ReactNode } from 'react';
import { ResponsiveContainer } from 'recharts';
import { useQueryClient } from '@tanstack/react-query';
import type { ChartTheme } from '@/components/shared/useChartTheme';

/** Piezas comunes de las pestañas de objetivos de Finanzas (Números, Liquidez y cumplimiento). */

export const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
export const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const pesos = (v: number) => `$${n0.format(v)}`;
export const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
/** Porcentaje que ya viene en % (3,18). */
export const pct = (v: number | null, d = 2) => (v === null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`);
/** Tasa que viene como fracción (0,258 → 25,8%). */
export const tasa = (v: number | null, d = 1) => (v === null ? '—' : pct(v * 100, d));
export const diasTxt = (v: number | null) => (v === null ? '—' : `${n1.format(v)} d`);
export const etiquetaMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1]!;

export type Estado = 'verde' | 'amarillo' | 'rojo' | 'sin-dato';
/** Verde desde 100%, amarillo desde 90%. */
export const estadoCumplimiento = (c: number | null): Estado => (c === null ? 'sin-dato' : c >= 100 ? 'verde' : c >= 90 ? 'amarillo' : 'rojo');
export const colorEstado = (e: Estado) =>
  e === 'verde' ? 'rgb(var(--status-green))' : e === 'amarillo' ? 'rgb(var(--status-yellow))' : e === 'rojo' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-500))';

export const th = 'px-3 py-2.5 text-right font-semibold whitespace-nowrap';
export const thL = 'px-3 py-2.5 text-left font-semibold whitespace-nowrap';
export const td = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';
export const tdL = 'px-3 py-2 text-left whitespace-nowrap';

export function Objetivo({ numero, titulo, subtitulo, children }: { numero: string; titulo: string; subtitulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:p-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">{numero}</p>
        <h3 className="mt-1 text-2xl font-semibold text-slate-100">{titulo}</h3>
        <p className="mt-1 text-sm text-slate-400">{subtitulo}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * Caja resumen del objetivo: valor real contra la referencia y, a la derecha, el cumplimiento con su color. Si el objetivo no
 * tiene meta (`cumplimiento` sin pasar), a la derecha va un dato secundario (`lateral`) o nada.
 */
export function Resumen({
  valor,
  referencia,
  detalle,
  cumplimiento,
  hint,
  hintCumplimiento,
  lateral,
}: {
  valor: string;
  referencia: string;
  detalle: string;
  cumplimiento?: number | null;
  hint: string;
  hintCumplimiento?: string;
  lateral?: { valor: string; etiqueta: string; hint: string };
}) {
  return (
    <div className="flex items-center justify-between gap-6 rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5">
      <div title={hint} className="cursor-help">
        <p className="text-slate-100">
          <span className="text-5xl font-semibold tabular-nums">{valor}</span> <span className="text-lg text-slate-400">{referencia}</span>
        </p>
        <p className="mt-1 text-sm text-slate-500">{detalle}</p>
      </div>
      {cumplimiento !== undefined ? (
        <div title={hintCumplimiento} className="cursor-help text-right">
          <p className="text-5xl font-semibold tabular-nums" style={{ color: colorEstado(estadoCumplimiento(cumplimiento)) }}>
            {cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`}
          </p>
          <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">cumplimiento</p>
        </div>
      ) : lateral ? (
        <div title={lateral.hint} className="cursor-help text-right">
          <p className="text-4xl font-semibold tabular-nums text-slate-300">{lateral.valor}</p>
          <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">{lateral.etiqueta}</p>
        </div>
      ) : null}
    </div>
  );
}

export function Grafico({ titulo, ayuda, alto = 380, children }: { titulo: string; ayuda: string; alto?: number; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
      <h4 className="text-lg font-semibold text-slate-100">{titulo}</h4>
      <p className="mb-4 text-sm text-slate-400">{ayuda}</p>
      <div style={{ height: alto }}>
        <ResponsiveContainer width="100%" height="100%">
          {children as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export const tooltipProps = (t: ChartTheme) => ({
  contentStyle: { background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8, fontSize: 14 },
  labelStyle: { color: t.tooltipText },
});

/** Índice del mes clickeado en un gráfico de recharts (null si se clickeó fuera de una barra). */
export const indiceClick = (s: unknown): number | null => {
  const i = (s as { activeTooltipIndex?: number } | null)?.activeTooltipIndex;
  return typeof i === 'number' ? i : null;
};

export function Plegable({ titulo, abierto, onToggle, children }: { titulo: string; abierto: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900">
      <button type="button" onClick={onToggle} className="flex w-full items-center justify-between px-5 py-4 text-left text-base font-semibold text-slate-200 hover:text-white">
        {titulo}
        <span className={`text-xl text-slate-500 transition-transform ${abierto ? 'rotate-90' : ''}`}>›</span>
      </button>
      {abierto && <div className="overflow-x-auto border-t border-slate-800 px-3 pb-4">{children}</div>}
    </div>
  );
}

/** Botón "Forzar sincronización": pide la API con refresh=1 y deja la respuesta en la caché de react-query. */
export function useForzarSync<T>(queryKey: unknown[], url: string) {
  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [errorSync, setErrorSync] = useState<string | null>(null);
  async function forzarSync() {
    setSincronizando(true);
    setErrorSync(null);
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const body = (await res.json()) as { ok: boolean; data?: T; error?: string };
      if (!res.ok || !body.ok || !body.data) throw new Error(body.error ?? 'No se pudo sincronizar con Odoo.');
      queryClient.setQueryData(queryKey, body.data);
    } catch (err) {
      setErrorSync(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }
  return { sincronizando, errorSync, forzarSync };
}

export function BotonSync({ sincronizando, onClick, title }: { sincronizando: boolean; onClick: () => void; title: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={sincronizando}
      title={title}
      className="flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded border border-slate-700 px-3 text-sm text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${sincronizando ? 'animate-spin' : ''}`} aria-hidden="true">
        <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
        <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
        <path d="M16 16h5v5" />
      </svg>
      {sincronizando ? 'Sincronizando…' : 'Forzar sincronización'}
    </button>
  );
}
