import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { ResponsiveContainer } from 'recharts';
import { useQueryClient } from '@tanstack/react-query';
import type { ChartTheme } from '@/components/shared/useChartTheme';
import Tip from '@/components/shared/Tip';
import type { EmpresaFinanzas } from '@/lib/odoo/reference';
import type { DocumentoExport } from './exportar-objetivo';

/** Piezas comunes de las pestañas de objetivos de Finanzas (Números, Liquidez y cumplimiento). */

export const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
export const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const pesos = (v: number) => `$${n0.format(v)}`;
export const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
/** Número completo con la versión reducida al lado, para los textos de las cards. */
export const plata = (v: number) => `${pesos(v)} (${pesosM(v)})`;

/** Subrayado punteado sobre todo lo que se puede explicar de dónde sale (mismo patrón que Calidad y Compras). */
export function Explica({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Tip text={text} className="cursor-help border-b border-dotted border-slate-500">
      {children}
    </Tip>
  );
}

const EMPRESAS: { id: EmpresaFinanzas; nombre: string }[] = [
  { id: 'ambas', nombre: 'Ambas empresas' },
  { id: 'frontera', nombre: 'Frontera Living' },
  { id: 'presupuesto', nombre: 'Presupuesto' },
];

export const nombreEmpresa = (e: EmpresaFinanzas) => EMPRESAS.find((x) => x.id === e)?.nombre ?? e;

export function SelectorEmpresa({ empresa, onChange }: { empresa: EmpresaFinanzas; onChange: (e: EmpresaFinanzas) => void }) {
  return (
    <div className="flex w-fit gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1" role="group" aria-label="Empresa">
      {EMPRESAS.map((e) => (
        <button
          key={e.id}
          type="button"
          aria-pressed={empresa === e.id}
          onClick={() => onChange(e.id)}
          className={`rounded px-3 py-1.5 text-sm transition-colors ${empresa === e.id ? 'bg-brand-600 font-semibold text-white' : 'text-slate-300 hover:bg-slate-800'}`}
        >
          {e.nombre}
        </button>
      ))}
    </div>
  );
}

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

export function Objetivo({ numero, titulo, subtitulo, exportar, children }: { numero: string; titulo: string; subtitulo: string; exportar?: () => DocumentoExport; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">{numero}</p>
          <h3 className="mt-1 text-2xl font-semibold text-slate-100">{titulo}</h3>
          <p className="mt-1 text-sm text-slate-400">{subtitulo}</p>
        </div>
        {exportar && <BotonesExportar obtener={exportar} />}
      </div>
      {children}
    </section>
  );
}

/** Descarga del objetivo en Excel y PDF (se arman en el navegador con lo que ya está en pantalla). */
function BotonesExportar({ obtener }: { obtener: () => DocumentoExport }) {
  const [haciendo, setHaciendo] = useState<'xlsx' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function descargar(formato: 'xlsx' | 'pdf', seccion: Element | null) {
    setHaciendo(formato);
    setError(null);
    try {
      const [{ exportarObjetivo }, { capturarGraficos }] = await Promise.all([import('./exportar-objetivo'), import('./capturar-graficos')]);
      // Los gráficos se copian de lo que está dibujado en pantalla: la imagen del archivo es la misma que ve quien descarga.
      await exportarObjetivo(formato, { ...obtener(), graficos: seccion ? await capturarGraficos(seccion) : [] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar el archivo.');
    } finally {
      setHaciendo(null);
    }
  }
  const clase =
    'flex h-9 items-center gap-2 whitespace-nowrap rounded border border-slate-700 px-3 text-sm text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2" role="group" aria-label="Descargar este objetivo">
        {(
          [
            ['xlsx', 'Excel', 'Descarga el resumen, los gráficos y las tablas de este objetivo en un Excel, con los números sin redondear.'],
            ['pdf', 'PDF', 'Descarga el resumen, los gráficos y las tablas de este objetivo en un PDF, con el logo y la fecha de generación.'],
          ] as const
        ).map(([formato, nombre, ayuda]) => (
          <button key={formato} type="button" className={clase} title={ayuda} disabled={haciendo !== null} onClick={(e) => descargar(formato, e.currentTarget.closest('section'))}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
              <path d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14" />
            </svg>
            {haciendo === formato ? 'Generando…' : nombre}
          </button>
        ))}
      </div>
      {error && <p className="text-xs text-status-red">{error}</p>}
    </div>
  );
}

/**
 * Caja resumen del objetivo: valor real contra la referencia y, a la derecha, el cumplimiento con su color. Si el objetivo no
 * tiene meta (`cumplimiento` sin pasar), a la derecha va un dato secundario (`lateral`) o nada.
 */
export function Resumen({
  valor,
  valorCorto,
  referencia,
  detalle,
  cumplimiento,
  hint,
  hintCumplimiento,
  lateral,
}: {
  valor: string;
  /** Versión reducida de un valor en pesos ("$812,3 M"), debajo del número completo. */
  valorCorto?: string;
  referencia: string;
  detalle: string;
  cumplimiento?: number | null;
  hint: string;
  hintCumplimiento?: string;
  lateral?: { valor: string; etiqueta: string; hint: string };
}) {
  return (
    <div className="flex items-center justify-between gap-6 rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5">
      <div>
        <p className="text-slate-100">
          <Explica text={hint}>
            <span className="text-5xl font-semibold tabular-nums">{valor}</span>
          </Explica>{' '}
          <span className="text-lg text-slate-400">{referencia}</span>
        </p>
        {valorCorto && <p className="mt-1 text-lg tabular-nums text-slate-300">≈ {valorCorto}</p>}
        <p className="mt-1 text-sm text-slate-500">{detalle}</p>
      </div>
      {cumplimiento !== undefined ? (
        <div className="text-right">
          <p className="text-5xl font-semibold tabular-nums" style={{ color: colorEstado(estadoCumplimiento(cumplimiento)) }}>
            {cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`}
          </p>
          <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">{hintCumplimiento ? <Explica text={hintCumplimiento}>cumplimiento</Explica> : 'cumplimiento'}</p>
        </div>
      ) : lateral ? (
        <div className="text-right">
          <p className="text-4xl font-semibold tabular-nums text-slate-300">{lateral.valor}</p>
          <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">
            <Explica text={lateral.hint}>{lateral.etiqueta}</Explica>
          </p>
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

/* ───────────────────────────── Orden de columnas ───────────────────────────── */

export type ValorOrden = number | string | null | undefined;
type Dir = 'asc' | 'desc';
interface EstadoOrden {
  orden: { k: string; dir: Dir } | null;
  alternar: (k: string) => void;
}
const OrdenCtx = createContext<EstadoOrden>({ orden: null, alternar: () => {} });

const vacio = (v: ValorOrden) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
function comparar(a: ValorOrden, b: ValorOrden, dir: Dir): number {
  // Lo que no tiene dato va siempre al final, en cualquier sentido.
  if (vacio(a) || vacio(b)) return vacio(a) && vacio(b) ? 0 : vacio(a) ? 1 : -1;
  const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
  return dir === 'asc' ? c : -c;
}

/**
 * Tabla con columnas que se ordenan al hacer click en el encabezado (<Th>): 1° click ascendente, 2° descendente, 3° vuelve al
 * orden original. `valores` da, por clave de columna, el dato con el que se ordena (el número, no el texto formateado).
 */
export function Ordenable<T>({ filas, valores, children }: { filas: T[]; valores: Record<string, (f: T) => ValorOrden>; children: (ordenadas: T[]) => ReactNode }) {
  const [orden, setOrden] = useState<EstadoOrden['orden']>(null);
  const ordenadas = useMemo(() => {
    const f = orden ? valores[orden.k] : undefined;
    return orden && f ? [...filas].sort((a, b) => comparar(f(a), f(b), orden.dir)) : filas;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filas, orden]);
  const alternar = (k: string) => setOrden((o) => (o?.k !== k ? { k, dir: 'asc' } : o.dir === 'asc' ? { k, dir: 'desc' } : null));
  return <OrdenCtx.Provider value={{ orden, alternar }}>{children(ordenadas)}</OrdenCtx.Provider>;
}

/** Encabezado de columna ordenable; va dentro de <Ordenable>. */
export function Th({ k, className = th, children }: { k: string; className?: string; children: ReactNode }) {
  const { orden, alternar } = useContext(OrdenCtx);
  const activo = orden?.k === k;
  return (
    <th className={className} aria-sort={activo ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => alternar(k)}
        title="Click para ordenar: ascendente, descendente y orden original"
        className="inline-flex items-center gap-1 font-[inherit] hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        {children}
        <span aria-hidden="true" className={`text-[10px] ${activo ? 'text-brand-400' : 'text-slate-600'}`}>
          {activo ? (orden.dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}
