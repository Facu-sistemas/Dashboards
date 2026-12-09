import { useMemo, useState } from 'react';
import { formatCompactCurrency } from '@/components/gerencia/format';
import { detalleMovimiento, type MovimientoMes, type TipoMov } from './cartera-clientes-calc';
import type { CarteraRecord } from '@/lib/odoo/cartera-clientes';

interface Props {
  movs: MovimientoMes[];
  byClient: Map<number, CarteraRecord[]>;
  clients: string[];
  vendors: string[];
  periodoActivo: number;
  umbralDormido: number;
}

// La matriz muestra los últimos 12 meses; el cálculo (altas, reactivados, bajas) usa todo el historial de Odoo.
const MESES_VISIBLES = 12;

const fmtFecha = (ds: string) => `${ds.slice(8, 10)}/${ds.slice(5, 7)}/${ds.slice(0, 4)}`;

interface TipoInfo {
  corto: string;
  color: string;
  sign: string;
  head: string;
  hover: string;
}

export default function CarteraMovimientos({ movs, byClient, clients, vendors, periodoActivo, umbralDormido }: Props) {
  const [sel, setSel] = useState<{ key: string; tipo: TipoMov } | null>(null);

  const tipos: Record<TipoMov, TipoInfo & { sub: string; fecha: string; extra: string; monto: string }> = {
    altas: {
      corto: 'Altas', color: 'text-status-green', sign: '+', head: '+ Altas',
      hover: 'Clientes activos al cierre cuya primera compra de toda la historia cae en el mes.',
      sub: 'Clientes cuya primera compra histórica cae en el mes', fecha: 'Primera compra', extra: 'Órdenes en el mes', monto: 'Monto 1ª compra',
    },
    react: {
      corto: 'Reactivados', color: 'text-status-green', sign: '+', head: '+ Reactivados',
      hover: 'Clientes que ya habían comprado antes, no eran activos al inicio del mes y lo son al cierre.',
      sub: 'Clientes dormidos o perdidos que volvieron a ser activos', fecha: 'Última compra', extra: 'Días sin comprar antes', monto: `Monto últimos ${periodoActivo} días`,
    },
    bdorm: {
      corto: 'Bajas: pasan a dormido', color: 'text-status-yellow', sign: '−', head: '− Bajas: pasan a dormido',
      hover: `Clientes activos al inicio del mes que dejaron de cumplir la regla (pasaron ${periodoActivo} días sin comprar o quedaron bajo el monto mínimo).`,
      sub: 'Clientes activos que dejaron de cumplir la regla en el mes', fecha: 'Última compra', extra: 'Días sin comprar', monto: `Monto ${periodoActivo} días (al inicio)`,
    },
    bperd: {
      corto: 'Pasan a perdido', color: 'text-status-red', sign: '', head: 'Bajas: pasan a perdido',
      hover: `Clientes que al cierre superan los ${umbralDormido} días sin comprar y al inicio del mes todavía no estaban perdidos. Salen de la cartera dormida: no restan de los activos.`,
      sub: `Clientes que superaron los ${umbralDormido} días sin comprar`, fecha: 'Última compra', extra: 'Días sin comprar', monto: 'Monto histórico',
    },
  };

  const visibles = useMemo(() => movs.slice(-MESES_VISIBLES), [movs]);
  const selMov = sel ? movs.find((m) => m.key === sel.key) : undefined;
  const detalle = useMemo(() => (selMov && sel ? detalleMovimiento(selMov, sel.tipo, byClient) : []), [selMov, sel, byClient]);

  if (visibles.length === 0) return null;

  function cell(m: MovimientoMes, tipo: TipoMov) {
    const on = sel?.key === m.key && sel.tipo === tipo;
    const t = tipos[tipo];
    const n = m.ids[tipo].length;
    return (
      <button
        type="button"
        onClick={() => setSel(on ? null : { key: m.key, tipo })}
        aria-pressed={on}
        aria-label={`${n} clientes: ${t.corto}, ${m.label}. Ver detalle`}
        title={`${t.corto} · ${m.label}: tocá para ver los ${n} clientes`}
        className={`min-w-[3.25rem] rounded border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums ${t.color} ${
          on ? 'border-brand-400 bg-brand-500/20' : 'border-slate-700 hover:border-brand-500/60'
        }`}
      >
        {t.sign}
        {n}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <p className="text-sm font-medium text-slate-200">Matriz de movimientos de clientes activos</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Activos al cierre = inicio + altas + reactivados − bajas que pasan a dormido. Tocá cualquier número para ver los clientes.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="p-2 text-left font-semibold">Mes</th>
                <th className="p-2 text-right font-semibold" title="Clientes activos al cierre del mes anterior.">Activos al inicio</th>
                {(['altas', 'react', 'bdorm', 'bperd'] as TipoMov[]).map((tipo) => (
                  <th key={tipo} className={`p-2 text-right font-semibold ${tipos[tipo].color}`} title={tipos[tipo].hover}>
                    {tipos[tipo].head}
                  </th>
                ))}
                <th className="p-2 text-right font-semibold" title="Clientes activos al cierre del mes (el mes en curso, a la fecha de corte).">Activos al cierre</th>
                <th className="p-2 text-right font-semibold" title="Activos al cierre menos activos al inicio.">Neto</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((m) => (
                <tr key={m.key} className="border-b border-slate-800/70">
                  <td className="p-2 text-left text-slate-200">{m.label}</td>
                  <td className="p-2 text-right font-mono tabular-nums text-slate-300">{m.inicio}</td>
                  <td className="p-1.5 text-right">{cell(m, 'altas')}</td>
                  <td className="p-1.5 text-right">{cell(m, 'react')}</td>
                  <td className="p-1.5 text-right">{cell(m, 'bdorm')}</td>
                  <td className="p-1.5 text-right">{cell(m, 'bperd')}</td>
                  <td className="p-2 text-right font-mono font-semibold tabular-nums text-slate-100">{m.cierre}</td>
                  <td className={`p-2 text-right font-mono tabular-nums ${m.neto > 0 ? 'text-status-green' : m.neto < 0 ? 'text-status-red' : 'text-slate-400'}`}>
                    {m.neto > 0 ? '+' : m.neto < 0 ? '−' : ''}
                    {Math.abs(m.neto)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Un cliente pasa a dormido al superar los {periodoActivo} días sin cumplir la regla de activo, y a perdido cuando supera los {umbralDormido} días sin comprar. Por eso "pasan a perdido" sale de la
          cartera dormida y no resta de los activos: ya había salido al pasar a dormido.
        </p>

        {sel && selMov ? (
          <div className="mt-5 rounded-lg border border-brand-500/40 bg-slate-950 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-400">Detalle</p>
                <p className="mt-1 text-base font-semibold text-slate-100">
                  {tipos[sel.tipo].corto} · {selMov.label} · {detalle.length} clientes
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{tipos[sel.tipo].sub}</p>
              </div>
              <button
                type="button"
                onClick={() => setSel(null)}
                className="rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-brand-500/60 hover:text-slate-100"
              >
                Cerrar detalle
              </button>
            </div>
            <div className="mt-3 max-h-[340px] overflow-auto">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead className="sticky top-0 bg-slate-950">
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="p-2 text-left font-semibold">Cliente</th>
                    <th className="p-2 text-right font-semibold">{tipos[sel.tipo].fecha}</th>
                    <th className="p-2 text-right font-semibold">{tipos[sel.tipo].extra}</th>
                    <th className="p-2 text-right font-semibold">{tipos[sel.tipo].monto}</th>
                    <th className="p-2 text-right font-semibold">Vendedor</th>
                  </tr>
                </thead>
                <tbody>
                  {detalle.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-4 text-center text-slate-500">Sin clientes en este movimiento.</td>
                    </tr>
                  ) : (
                    detalle.map((d) => (
                      <tr key={d.ci} className="border-b border-slate-800/60">
                        <td className="p-2 text-left text-slate-200">{clients[d.ci]}</td>
                        <td className="p-2 text-right font-mono text-xs tabular-nums text-slate-300">{fmtFecha(d.fecha)}</td>
                        <td className="p-2 text-right font-mono text-xs tabular-nums text-slate-300">{d.extra}</td>
                        <td className="p-2 text-right font-mono text-xs tabular-nums text-slate-300">{formatCompactCurrency(d.monto)}</td>
                        <td className="p-2 text-right text-xs text-slate-400">{vendors[d.vendor]}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="mt-5 rounded-lg border border-dashed border-slate-700 p-4 text-sm text-slate-500">Tocá un número de la matriz para ver el detalle de los clientes.</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { t: 'Alta', c: 'text-status-green', d: 'Primera compra de la historia del cliente: fecha mínima sobre todo el historial, sin recortar por ventana. Cuenta una sola vez, en el mes de esa compra.' },
          { t: 'Reactivado', c: 'text-status-green', d: 'Cliente que ya había comprado antes, estaba dormido o perdido y vuelve a cumplir la regla de activo.' },
          { t: 'Baja: dormido y perdido', c: 'text-status-yellow', d: `Dormido: cliente activo que deja de cumplir la regla (pasa los ${periodoActivo} días sin comprar o queda bajo el monto mínimo). Perdido: supera los ${umbralDormido} días sin comprar.` },
          { t: 'Un cliente = una razón social', c: 'text-brand-400', d: 'Hoy cada cliente es el contacto tal como está cargado en Odoo. Unificar sucursales y razones sociales por CUIT queda pendiente de la corrección en Odoo.' },
        ].map((x) => (
          <div key={x.t} className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <p className={`text-sm font-semibold ${x.c}`}>{x.t}</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">{x.d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
