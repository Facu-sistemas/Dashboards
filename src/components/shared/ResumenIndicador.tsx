import type { ReactNode } from 'react';

const pct = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

interface Props {
  /** El mismo nombre que tiene la tarjeta en el Tablero central. */
  titulo: string;
  /** La cuenta en una línea, para el hover. */
  tip: string;
  real: number;
  base: number;
  /** Objetivo y margen de alerta del indicador en el catálogo del Tablero central. */
  objetivo: number;
  tolerancia?: number;
  /** real ÷ base escrito con sus unidades. */
  cuenta: ReactNode;
  /** Qué datos se cruzan. */
  children: ReactNode;
  className?: string;
}

/** Cabecera de una pestaña de detalle: el número del indicador del Tablero central, con la cuenta y el origen de los datos a la vista. */
export default function ResumenIndicador({ titulo, tip, real, base, objetivo, tolerancia = 0.05, cuenta, children, className = '' }: Props) {
  const valor = base > 0 ? (real / base) * 100 : null;
  const color = valor == null ? 'text-slate-400' : valor >= objetivo ? 'text-status-green' : valor >= objetivo * (1 - tolerancia) ? 'text-status-yellow' : 'text-status-red';

  return (
    <div className={`flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-slate-800 bg-slate-900 p-4 ${className}`}>
      <div title={tip}>
        <p className="text-xs uppercase tracking-wide text-slate-500">{titulo}</p>
        <p className={`text-3xl font-bold tabular-nums ${color}`}>{valor == null ? '—' : `${pct.format(valor)}%`}</p>
        <p className="text-xs text-slate-500">objetivo {objetivo}%</p>
      </div>
      <div className="text-sm text-slate-300">{cuenta}</div>
      <p className="min-w-64 flex-1 text-xs text-slate-500">{children}</p>
    </div>
  );
}
