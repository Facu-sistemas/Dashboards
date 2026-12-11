import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';

/** ¿La cuenta actual puede editar el tablero? (solo Laura y dev; ver lib/calidad-sgc-permisos.ts). */
export const SgcEditableContext = createContext(true);
export const useSgcEditable = () => useContext(SgcEditableContext);
import { fmtPct, semaforoSgc, type Semaforo } from './sgc-calc';
import type { EstadoItem } from './sgc-types';

export const SEM_BG: Record<Semaforo, string> = {
  verde: 'bg-status-green',
  amarillo: 'bg-status-yellow',
  rojo: 'bg-status-red',
  gris: 'bg-slate-600',
};
export const SEM_TEXT: Record<Semaforo, string> = {
  verde: 'text-status-green',
  amarillo: 'text-status-yellow',
  rojo: 'text-status-red',
  gris: 'text-slate-400',
};
export const SEM_SOFT: Record<Semaforo, string> = {
  verde: 'bg-status-green/15 text-status-green ring-status-green/30',
  amarillo: 'bg-status-yellow/15 text-status-yellow ring-status-yellow/30',
  rojo: 'bg-status-red/15 text-status-red ring-status-red/30',
  gris: 'bg-slate-800 text-slate-400 ring-slate-700',
};

/** Color de cada estado de actividad en la matriz (mismo código que el semáforo). */
export const ESTADO_CELDA: Record<EstadoItem | 'vacio', { cls: string; icon: string }> = {
  terminado: { cls: 'bg-status-green/85 text-white', icon: '✓' },
  en_proceso: { cls: 'bg-status-yellow/80 text-slate-950', icon: '◐' },
  pendiente: { cls: 'bg-status-red/75 text-white', icon: '✕' },
  revisar: { cls: 'bg-accent-purple/70 text-white', icon: '?' },
  na: { cls: 'bg-slate-800 text-slate-500', icon: '–' },
  vacio: { cls: 'border border-dashed border-slate-700 text-slate-600', icon: '' },
};

export function Dot({ sem, className = '' }: { sem: Semaforo; className?: string }) {
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${SEM_BG[sem]} ${className}`} aria-hidden />;
}

export function Chip({ sem, children, title }: { sem: Semaforo; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${SEM_SOFT[sem]}`}>
      <Dot sem={sem} className="h-1.5 w-1.5" />
      {children}
    </span>
  );
}

/** Barra de avance coloreada con el semáforo. */
export function Barra({ pct, className = '' }: { pct: number | null; className?: string }) {
  const sem = semaforoSgc(pct);
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-slate-800 ${className}`}>
      <div className={`h-full rounded-full ${SEM_BG[sem]} transition-all`} style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%` }} />
    </div>
  );
}

export function PctSem({ pct, className = '' }: { pct: number | null; className?: string }) {
  return <span className={`font-semibold tabular-nums ${SEM_TEXT[semaforoSgc(pct)]} ${className}`}>{fmtPct(pct)}</span>;
}

export function Kpi({ label, value, hint, sem, sub, onClick }: { label: string; value: ReactNode; hint: string; sem?: Semaforo; sub?: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      title={hint}
      className={`flex flex-col gap-1 rounded-lg border border-slate-800 bg-slate-900 p-4 text-left ${onClick ? 'transition hover:border-slate-600' : ''}`}
    >
      <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
        {sem && <Dot sem={sem} />}
        {label}
      </p>
      <p className={`text-2xl font-semibold tabular-nums ${sem ? SEM_TEXT[sem] : 'text-slate-100'}`}>{value}</p>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </Tag>
  );
}

export function Section({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-200">{title}</h3>
          {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="w-[min(42rem,calc(100vw-2rem))] rounded-xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
        <h3 className="text-base font-semibold">{title}</h3>
        <button onClick={onClose} className="rounded px-2 text-xl leading-none text-slate-400 hover:text-slate-100" aria-label="Cerrar">
          ×
        </button>
      </div>
      <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
      {footer && <div className="flex items-center justify-between gap-3 border-t border-slate-800 px-5 py-3">{footer}</div>}
    </dialog>
  );
}

export const inputCls =
  'w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none';
export const btnCls = 'rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition hover:border-slate-500 hover:bg-slate-800';
export const btnPrimCls = 'rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-brand-500';

export function Campo({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-slate-400 ${className}`} title={hint}>
      {label}
      {children}
    </label>
  );
}
