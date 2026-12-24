import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { colorHex, type Dia, type MaiCorteDia, type MaiEstado, type Sku } from '@/lib/espumado-mai';
import type { MaiVivo } from '@/pages/api/espumado-mai-vivo';

export interface MaiUi {
  desde: string;
  hasta: string;
  solo: boolean;
  fechaSel: string;
  tipoSel: number;
  colSel: string | null;
  modo: 'p90' | 'prom';
  porMed: boolean;
  desdeC: string;
  diaSel: string | null;
  vMes: string;
}

export interface MaiCtx {
  sk: Sku[];
  st: MaiEstado;
  /** Aplica un cambio sobre una copia del estado y lo guarda. */
  mutar: (fn: (s: MaiEstado) => void) => void;
  ui: MaiUi;
  setUi: (p: Partial<MaiUi>) => void;
  hoy: string;
  dias: Dia[];
  stock: number[];
  ideal: number[];
  vivo: MaiVivo | undefined;
  corteDe: (f: string) => MaiCorteDia | undefined;
  skIdx: (clave: string) => number | undefined;
  /** Índices de SKU que se venden (188 x 276 de los colores con peso con cáscara). */
  iVenta: number[];
  clientes: string[];
  cortesComunes: string[];
}

const Ctx = createContext<MaiCtx | null>(null);

export function MaiProvider({ valor, children }: { valor: MaiCtx; children: ReactNode }) {
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useMai(): MaiCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useMai fuera de MaiProvider');
  return c;
}

export const nf0 = new Intl.NumberFormat('es-AR');
export const nf2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = (n: number) => nf0.format(n);
export const fkg = (n: number) => nf2.format(n);

export const cardCls = 'rounded-lg border border-slate-800 bg-slate-900 p-4';
export const inputCls = 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';
export const thCls = 'px-2 py-1.5 font-medium';
export const tdCls = 'px-2 py-1.5';

export function Btn({ on, grande, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; grande?: boolean }) {
  return (
    <button
      type="button"
      {...p}
      className={`rounded border text-sm font-medium transition-colors ${grande ? 'px-4 py-2.5' : 'px-3 py-1.5'} ${
        on ? 'border-brand-500 bg-brand-500/15 text-slate-100' : 'border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-slate-100'
      } ${p.className ?? ''}`}
    />
  );
}

export function Sw({ c }: { c: string }) {
  return <span className="mr-1.5 inline-block h-3 w-3 shrink-0 rounded-sm border border-slate-500 align-middle" style={{ background: colorHex(c) }} />;
}

export function Card({ titulo, children, className = '' }: { titulo?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`${cardCls} ${className}`}>
      {titulo && <h3 className="mb-2 text-sm font-semibold text-slate-200">{titulo}</h3>}
      {children}
    </section>
  );
}

export const Ayuda = ({ children }: { children: ReactNode }) => <p className="mb-2 text-xs text-slate-500">{children}</p>;

export function Aviso({ children, tono = 'warn' }: { children: ReactNode; tono?: 'warn' | 'bad' | 'info' }) {
  const t = tono === 'bad' ? 'border-status-red/40 bg-status-red/10 text-status-red' : tono === 'info' ? 'border-slate-700 bg-slate-800/40 text-slate-300' : 'border-status-yellow/40 bg-status-yellow/10 text-slate-200';
  return <div className={`rounded border p-3 text-sm ${t}`}>{children}</div>;
}

/** Número que se confirma al salir del campo o con Enter (no en cada tecla), para poder borrar y escribir tranquilo. */
export function NumInput({
  value,
  onCommit,
  vacioSiCero = false,
  className = '',
  ancho = 'w-16',
  ...rest
}: {
  value: number;
  onCommit: (v: number | null) => void;
  vacioSiCero?: boolean;
  className?: string;
  ancho?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const mostrar = vacioSiCero && !value ? '' : String(value);
  const [t, setT] = useState(mostrar);
  useEffect(() => setT(mostrar), [mostrar]);
  const commit = () => {
    if (t === mostrar) return;
    if (t.trim() === '') return onCommit(null);
    onCommit(Math.max(0, Math.floor(+t || 0)));
  };
  return (
    <input
      {...rest}
      type="number"
      min={0}
      value={t}
      onChange={(e) => setT(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={`${inputCls} ${ancho} text-right tabular-nums ${className}`}
    />
  );
}
