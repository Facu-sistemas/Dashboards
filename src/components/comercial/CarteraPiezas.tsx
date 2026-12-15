import { useMemo, useState, type ReactNode } from 'react';
import Tip from '@/components/shared/Tip';
import { formatCompactCurrency } from '@/components/gerencia/format';
import type { DetalleCliente } from './cartera-clientes-calc';

/** Piezas que comparten los paneles de Salud de la Cartera. */

export const fmtFecha = (ds: string) => `${ds.slice(8, 10)}/${ds.slice(5, 7)}/${ds.slice(0, 4)}`;
export const conSigno = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const colorNeto = (n: number) => (n > 0 ? 'text-status-green' : n < 0 ? 'text-status-red' : 'text-slate-400');

/** Semáforo de cumplimiento: verde 100% o más, amarillo 90% a 99%, rojo menos de 90%. */
export function semaforo(pct: number | null): { texto: string; barra: string; estado: string } {
  if (pct === null) return { texto: 'text-slate-400', barra: 'bg-slate-700', estado: 'Sin datos' };
  if (pct >= 100) return { texto: 'text-status-green', barra: 'bg-status-green', estado: 'Cumple' };
  if (pct >= 90) return { texto: 'text-status-yellow', barra: 'bg-status-yellow', estado: 'Cerca' };
  return { texto: 'text-status-red', barra: 'bg-status-red', estado: 'No cumple' };
}

/** Panel con título y la línea "Fuente · Período · Lógica" que explica de dónde sale cada número. */
export function Panel({ titulo, fuente, periodo, logica, children }: { titulo: string; fuente: string; periodo: string; logica: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-lg border border-slate-800 bg-slate-900 p-5">
      <h3 className="text-base font-semibold text-slate-100">{titulo}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
        <strong className="text-slate-300">Fuente:</strong> {fuente} · <strong className="text-slate-300">Período:</strong> {periodo} ·{' '}
        <strong className="text-slate-300">Lógica:</strong> {logica}
      </p>
      {children}
    </section>
  );
}

export interface Columna {
  label: string;
  tip: string;
  color?: string;
}

export function Encabezado({ cols }: { cols: Columna[] }) {
  return (
    <thead>
      <tr className="border-b border-slate-800 text-xs text-slate-400">
        {cols.map((c, i) => (
          <th key={c.label} scope="col" className={`p-2 font-semibold ${i === 0 ? 'text-left' : 'text-right'} ${c.color ?? ''}`}>
            <Tip text={c.tip} className="cursor-help">
              {c.label}
            </Tip>
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** Número de una matriz que abre su detalle. */
export function BotonNumero({ texto, color, activo, etiqueta, onClick }: { texto: string; color: string; activo: boolean; etiqueta: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      aria-label={`${texto}. ${etiqueta}. Ver detalle`}
      title={`${etiqueta}: tocá para ver el detalle`}
      className={`min-w-[3.5rem] rounded border px-2.5 py-1.5 text-sm font-semibold tabular-nums ${color} ${activo ? 'border-brand-400 bg-brand-500/20' : 'border-slate-700 hover:border-brand-500/60'}`}
    >
      {texto}
    </button>
  );
}

interface TablaProps {
  filas: DetalleCliente[];
  clients: string[];
  vendors: string[];
  monto: string;
  montoTip: string;
}

export function TablaClientes({ filas, clients, vendors, monto, montoTip }: TablaProps) {
  const conMov = filas.some((f) => f.mov);
  const conMeses = filas.some((f) => f.meses !== undefined);
  const cols: Columna[] = [
    { label: 'Cliente', tip: 'Contacto tal como está cargado en el pedido o la factura de Odoo.' },
    ...(conMov ? [{ label: 'Movimiento', tip: 'Si entró o salió del grupo en el mes, y por qué.' }] : []),
    ...(conMeses ? [{ label: 'Meses con compra', tip: 'Meses distintos con compras en los 12 meses anteriores a su última compra.' }] : []),
    { label: 'Última compra', tip: 'Última compra hasta el cierre del mes (o hasta la fecha de corte).' },
    { label: 'Días sin comprar', tip: 'Días entre la última compra y el cierre del mes (o la fecha de corte).' },
    { label: monto, tip: montoTip },
    { label: 'Vendedor', tip: 'Vendedor de la última compra del cliente.' },
  ];
  return (
    <div className="mt-3 max-h-[360px] overflow-auto" role="region" aria-label="Clientes del detalle" tabIndex={0}>
      <table className="w-full min-w-[680px] border-collapse text-sm">
        <Encabezado cols={cols} />
        <tbody>
          {filas.length === 0 && (
            <tr>
              <td colSpan={cols.length} className="p-4 text-center text-slate-400">
                Sin clientes.
              </td>
            </tr>
          )}
          {filas.map((f) => (
            <tr key={f.ci} className="border-b border-slate-800/60">
              <th scope="row" className="p-2 text-left font-normal text-slate-200">
                {clients[f.ci]}
              </th>
              {conMov && <td className={`p-2 text-right text-xs ${f.entra ? 'text-status-green' : 'text-status-yellow'}`}>{f.mov}</td>}
              {conMeses && <td className="p-2 text-right tabular-nums text-slate-300">{f.meses}</td>}
              <td className="p-2 text-right tabular-nums text-slate-300">{fmtFecha(f.fecha)}</td>
              <td className="p-2 text-right tabular-nums text-slate-300">{f.dias}</td>
              <td className="p-2 text-right tabular-nums text-slate-300">{formatCompactCurrency(f.monto)}</td>
              <td className="p-2 text-right text-xs text-slate-400">{vendors[f.vendor]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const COLS_NETO: Columna[] = [
  { label: 'Vendedor', tip: 'Vendedor de la última compra de cada cliente. Tocalo para ver sus clientes.' },
  { label: 'Entran', tip: 'Clientes del vendedor que entraron al grupo en el mes.' },
  { label: 'Salen', tip: 'Clientes del vendedor que salieron del grupo en el mes.' },
  { label: 'Neto', tip: 'Entran menos salen.' },
];

/** Neto abierto por vendedor; al tocar uno se ven sus clientes. */
function NetoPorVendedor(props: TablaProps) {
  const { filas, vendors } = props;
  const [vend, setVend] = useState<number | null>(null);
  const grupos = useMemo(() => {
    const t = new Map<number, { vendor: number; entran: number; salen: number }>();
    for (const f of filas) {
      const g = t.get(f.vendor) ?? { vendor: f.vendor, entran: 0, salen: 0 };
      if (f.entra) g.entran++;
      else g.salen++;
      t.set(f.vendor, g);
    }
    return [...t.values()].sort((a, b) => a.entran - a.salen - (b.entran - b.salen));
  }, [filas]);
  const entran = filas.filter((f) => f.entra).length;
  const salen = filas.length - entran;

  return (
    <>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse text-sm">
          <Encabezado cols={COLS_NETO} />
          <tbody>
            {grupos.map((g) => (
              <tr key={g.vendor} className="border-b border-slate-800/60">
                <th scope="row" className="p-1.5 text-left font-normal">
                  <button
                    type="button"
                    aria-pressed={vend === g.vendor}
                    onClick={() => setVend(vend === g.vendor ? null : g.vendor)}
                    className={`rounded border px-2.5 py-1.5 text-left text-slate-200 ${vend === g.vendor ? 'border-brand-400 bg-brand-500/20' : 'border-slate-700 hover:border-brand-500/60'}`}
                  >
                    {vendors[g.vendor]}
                  </button>
                </th>
                <td className="p-2 text-right tabular-nums text-slate-300">{g.entran}</td>
                <td className="p-2 text-right tabular-nums text-slate-300">{g.salen}</td>
                <td className={`p-2 text-right font-semibold tabular-nums ${colorNeto(g.entran - g.salen)}`}>{conSigno(g.entran - g.salen)}</td>
              </tr>
            ))}
            <tr className="font-semibold text-slate-100">
              <th scope="row" className="p-2 text-left">
                Total
              </th>
              <td className="p-2 text-right tabular-nums">{entran}</td>
              <td className="p-2 text-right tabular-nums">{salen}</td>
              <td className="p-2 text-right tabular-nums">{conSigno(entran - salen)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {vend !== null && <TablaClientes {...props} filas={filas.filter((f) => f.vendor === vend)} />}
    </>
  );
}

export interface DetalleInfo {
  titulo: string;
  sub: string;
  monto: string;
  montoTip: string;
  filas: DetalleCliente[];
  /** Abrir por vendedor (neto) en vez de listar los clientes. */
  porVendedor?: boolean;
}

export function Detalle({ info, clients, vendors, onClose }: { info: DetalleInfo; clients: string[]; vendors: string[]; onClose: () => void }) {
  const tabla = { filas: info.filas, clients, vendors, monto: info.monto, montoTip: info.montoTip };
  return (
    <div className="mt-4 rounded-lg border border-brand-500/40 bg-slate-950 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-base font-semibold text-slate-100">{info.titulo}</p>
          <p className="mt-0.5 text-xs text-slate-400">{info.sub}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-brand-500/60 hover:text-slate-100"
        >
          Cerrar detalle
        </button>
      </div>
      {info.porVendedor ? <NetoPorVendedor key={info.titulo} {...tabla} /> : <TablaClientes {...tabla} />}
    </div>
  );
}
