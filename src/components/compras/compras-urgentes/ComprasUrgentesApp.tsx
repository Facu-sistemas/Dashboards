import { useEffect, useMemo, useState } from 'react';
import { leerPeriodoDeUrl } from '@/lib/mes-desde-url';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import type { ComprasUrgentesData } from '@/lib/odoo/compras-urgentes';

const num = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');
const hoyIso = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const hace = (meses: number) => {
  const d = new Date(Date.now() - 3 * 3_600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - meses, 1)).toISOString().slice(0, 10);
};
const PRESETS = [
  { l: '3 meses', m: 2 },
  { l: '6 meses', m: 5 },
  { l: '12 meses', m: 11 },
];
const inp = 'rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-200';

function Th({ label, tip, right }: { label: string; tip: string; right?: boolean }) {
  return (
    <th scope="col" className={`px-3 py-2 font-medium ${right ? 'text-right' : 'text-left'}`}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">{label}</Tip>
    </th>
  );
}

function Contenido() {
  const [desde, setDesde] = useState(hace(2));
  const [hasta, setHasta] = useState(hoyIso());
  const [busqueda, setBusqueda] = useState('');
  // Al entrar desde el Tablero central (?mes=YYYY-MM) el rango queda en el mes, trimestre o año que se estaba mirando.
  useEffect(() => {
    const p = leerPeriodoDeUrl();
    if (!p) return;
    const desdeMes = p.tipo === 'mes' ? p.mesIdx : p.tipo === 'trimestre' ? p.mesIdx - (p.mesIdx % 3) : 0;
    setDesde(new Date(Date.UTC(p.anio, desdeMes, 1)).toISOString().slice(0, 10));
    setHasta(new Date(Date.UTC(p.anio, p.mesIdx + 1, 0)).toISOString().slice(0, 10));
  }, []);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && desde <= hasta;
  const q = useApiQuery<ComprasUrgentesData>(['compras-urgentes', desde, hasta], `/api/compras-urgentes?desde=${desde}&hasta=${hasta}`, { enabled: ok });

  const filas = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    return (q.data?.ordenes ?? []).filter((o) => !t || `${o.orden} ${o.proveedor} ${o.motivo} ${o.comprador}`.toLowerCase().includes(t));
  }, [q.data, busqueda]);

  const porMotivo = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of filas) {
      const k = o.motivo.trim() || '(sin motivo)';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [filas]);
  const monedas = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of filas) m.set(o.moneda, (m.get(o.moneda) ?? 0) + o.total);
    return [...m.entries()];
  }, [filas]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 text-sm text-slate-400">
        <label className="grid gap-1">Desde <input type="date" className={inp} value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="grid gap-1">Hasta <input type="date" className={inp} value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        {PRESETS.map((p) => (
          <button key={p.m} type="button" className="rounded-md border border-slate-700 px-3 py-1.5 hover:bg-slate-800" onClick={() => { setDesde(hace(p.m)); setHasta(hoyIso()); }}>
            {p.l}
          </button>
        ))}
        <label className="grid gap-1">Buscar <input type="search" className={inp} placeholder="Orden, proveedor o motivo" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} /></label>
        <div className="ml-auto"><LastUpdated dataUpdatedAt={q.dataUpdatedAt} /></div>
      </div>

      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar las compras: {(q.error as Error).message}</p>}
      {q.isLoading ? (
        <div className="h-32 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : q.data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <Tip text="Órdenes de compra con Urgencia = Sí, no canceladas, con fecha de orden dentro del rango." className="cursor-help">
                <p className="text-3xl font-semibold tabular-nums text-status-yellow">{filas.length}</p>
                <p className="font-medium text-slate-200">Compras urgentes</p>
              </Tip>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <Tip text="Suma de amount_total de esas órdenes (con impuestos), separada por moneda." className="cursor-help">
                <p className="text-xl font-semibold tabular-nums text-slate-100">{monedas.length ? monedas.map(([m, t]) => `${m} ${num.format(t)}`).join(' · ') : '—'}</p>
                <p className="font-medium text-slate-200">Importe total</p>
              </Tip>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <Tip text="Motivos más repetidos, tal como los escribió el comprador en el campo Motivo." className="cursor-help">
                <p className="text-sm text-slate-300">{porMotivo.slice(0, 3).map(([m, n]) => `${m} (${n})`).join(' · ') || '—'}</p>
                <p className="font-medium text-slate-200">Motivos más frecuentes</p>
              </Tip>
            </div>
          </div>

          {filas.length === 0 ? (
            <p className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">No hay compras urgentes en este rango.</p>
          ) : (
            <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900" role="region" aria-label="Compras urgentes" tabIndex={0}>
              <table className="w-full min-w-[64rem] text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <Th label="Orden" tip="Número de la orden de compra en Odoo (purchase.order)." />
                    <Th label="Fecha" tip="Fecha de la orden (date_order)." />
                    <Th label="Proveedor" tip="Proveedor de la orden." />
                    <Th label="Motivo" tip="Campo Motivo (x_studio_motivo) que carga el comprador cuando marca la urgencia." />
                    <Th label="Comprador" tip="Responsable de la compra (user_id)." />
                    <Th label="Entrega esperada" tip="Fecha prevista de entrega de la orden (date_planned)." />
                    <Th label="Recepción" tip="Estado de recepción de la mercadería (receipt_status)." />
                    <Th label="Estado" tip="Estado de la orden en Odoo." />
                    <Th label="Total" tip="Importe total con impuestos (amount_total)." right />
                  </tr>
                </thead>
                <tbody>
                  {filas.map((o) => (
                    <tr key={o.id} className="border-t border-slate-800 align-top hover:bg-slate-800/40">
                      <th scope="row" className="px-3 py-2 text-left font-medium text-slate-200">{o.orden}</th>
                      <td className="px-3 py-2 text-slate-300">{fecha(o.fecha)}</td>
                      <td className="px-3 py-2 text-slate-300">{o.proveedor}</td>
                      <td className="px-3 py-2 font-medium text-status-yellow">{o.motivo || <span className="font-normal text-slate-500">(sin motivo)</span>}</td>
                      <td className="px-3 py-2 text-slate-400">{o.comprador}</td>
                      <td className="px-3 py-2 text-slate-400">{fecha(o.entregaEsperada)}</td>
                      <td className="px-3 py-2 text-slate-400">{o.recepcion}</td>
                      <td className="px-3 py-2 text-slate-400">{o.estado}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-200">{o.moneda} {num.format(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}

export default function ComprasUrgentesApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
