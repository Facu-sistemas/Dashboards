import { useMemo, useState } from 'react';
import Tip from '@/components/shared/Tip';
import type { CondicionOcProveedor, PlanComprasMp } from '@/lib/plan-compras-mp-tipos';

// Condiciones de pago por proveedor: el tilde «sobre la OC» para los importadores que pagan un % al emitir la OC
// y el resto cuando sale del puerto (días antes de la llegada). Sin tilde, el pago sigue el término de Odoo (sobre la factura).
// Se guarda en Supabase (tabla plan_compras_condicion_oc), no en Odoo.

const INPUT = 'w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right text-xs text-slate-200 disabled:opacity-50';
const clave = (n: string) => n.trim().toLowerCase();

const TIP_SECCION =
  'Para los proveedores que cobran sobre la OC (ej. importadores: 20 % al emitir la OC y el 80 % cuando sale del puerto, 60 días antes de que llegue).\n\n' +
  'Tildado: el pago de ese proveedor se calcula con el % y los días de acá, en las compras nuevas y en las OC que ya están en camino (de esas, el % de la OC se da por pagado al emitirla).\n' +
  'Sin tildar: sigue el término de pago de la ficha del proveedor en Odoo (sobre la factura).\n\n' +
  'Se guarda en la web (no en Odoo) y cambia el Pago ($) de las dos pestañas, + y −.';

type Borrador = { sobreOc: boolean; pctOc: string; diasAntesLlegada: string };

export default function CondicionesPagoProveedores({ data, alGuardar }: { data: PlanComprasMp; alGuardar: () => void }) {
  const [buscar, setBuscar] = useState('');
  const [soloTildados, setSoloTildados] = useState(false);
  const [soloImportacion, setSoloImportacion] = useState(false);
  const [borradores, setBorradores] = useState<Record<string, Borrador>>({});
  const [guardando, setGuardando] = useState('');
  const [error, setError] = useState('');

  const cargadas = useMemo(() => new Map<string, CondicionOcProveedor>((data.condicionesOc?.condiciones ?? []).map((c) => [clave(c.proveedor), c])), [data]);
  const lista = useMemo(() => {
    const t = buscar.trim().toLowerCase();
    return (data.proveedoresPago ?? []).filter(
      (p) =>
        (!t || p.proveedor.toLowerCase().includes(t)) &&
        (!soloTildados || cargadas.get(clave(p.proveedor))?.sobreOc) &&
        (!soloImportacion || p.origenes.some((o) => o === 'China' || o === 'Brasil')),
    );
  }, [data, buscar, soloTildados, soloImportacion, cargadas]);

  if (!data.condicionesOc) return null;
  const tildados = (data.condicionesOc.condiciones ?? []).filter((c) => c.sobreOc).length;
  const editable = !!data.puedeEditar && data.condicionesOc.disponible;

  const valor = (prov: string): Borrador => {
    const b = borradores[clave(prov)];
    if (b) return b;
    const c = cargadas.get(clave(prov));
    return { sobreOc: !!c?.sobreOc, pctOc: c ? String(c.pctOc) : '20', diasAntesLlegada: c ? String(c.diasAntesLlegada) : '60' };
  };
  const cambiar = (prov: string, x: Partial<Borrador>) => setBorradores((b) => ({ ...b, [clave(prov)]: { ...valor(prov), ...x } }));
  const sucio = (prov: string) => {
    const b = borradores[clave(prov)];
    if (!b) return false;
    const c = cargadas.get(clave(prov));
    if (!c) return b.sobreOc;
    return b.sobreOc !== c.sobreOc || Number(b.pctOc) !== c.pctOc || Number(b.diasAntesLlegada) !== c.diasAntesLlegada;
  };

  const guardar = async (prov: string) => {
    const v = valor(prov);
    setGuardando(prov);
    setError('');
    try {
      const body = v.sobreOc
        ? { accion: 'guardar', proveedor: prov, sobreOc: true, pctOc: v.pctOc, diasAntesLlegada: v.diasAntesLlegada }
        : { accion: 'borrar', proveedor: prov };
      const r = await fetch('/api/plan-compras-condicion-oc', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) throw new Error(j.error ?? 'No se pudo guardar');
      setBorradores((b) => {
        const n = { ...b };
        delete n[clave(prov)];
        return n;
      });
      alGuardar();
    } catch (e) {
      setError(`${prov}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setGuardando('');
    }
  };

  return (
    <details className="group rounded-lg border border-slate-800">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-200">
        <span className="text-slate-500 transition-transform group-open:rotate-90">▸</span>
        <Tip text={TIP_SECCION} className="cursor-help border-b border-dotted border-slate-600">Condiciones de pago por proveedor</Tip>
        <span className="text-xs font-normal text-slate-500">
          {tildados === 0 ? 'ninguno con condición sobre la OC' : `${tildados} con condición sobre la OC`} · el resto sigue el término de Odoo
        </span>
      </summary>
      <div className="space-y-2 px-3 pb-3">
        {!data.condicionesOc.disponible && (
          <p className="rounded border border-slate-700 bg-slate-900 p-2 text-xs text-status-yellow">Falta crear la tabla en Supabase (docs/plan-compras-condicion-oc.sql). Mientras tanto todos siguen el término de pago de Odoo.</p>
        )}
        {data.condicionesOc.disponible && !data.puedeEditar && <p className="text-xs text-slate-500">Solo lectura: lo editan quienes editan la política de compras.</p>}
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <input className="w-64 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200" placeholder="Buscar proveedor…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={soloImportacion} onChange={(e) => setSoloImportacion(e.target.checked)} />Solo importación (China / Brasil)</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={soloTildados} onChange={(e) => setSoloTildados(e.target.checked)} />Solo los tildados</label>
          <span className="ml-auto">{lista.length} proveedores</span>
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="max-h-[28rem] overflow-auto rounded border border-slate-800">
          <table className="w-full text-xs tabular-nums">
            <thead className="sticky top-0 z-10 bg-slate-900 text-slate-400">
              <tr className="border-b border-slate-700">
                <th className="px-2 py-1.5 text-left font-medium">Proveedor</th>
                <th className="px-2 py-1.5 text-left font-medium"><Tip text="Término de pago de la ficha del proveedor en Odoo (pestaña Ventas y compras). Es el que se usa si no está tildado." className="cursor-help border-b border-dotted border-slate-600">Término en Odoo</Tip></th>
                <th className="px-2 py-1.5 text-left font-medium"><Tip text="Origen de los insumos que tienen a este proveedor como principal en el plan." className="cursor-help border-b border-dotted border-slate-600">Origen</Tip></th>
                <th className="px-2 py-1.5 text-right font-medium"><Tip text="Cuántos insumos del plan tienen a este proveedor como principal." className="cursor-help border-b border-dotted border-slate-600">Insumos</Tip></th>
                <th className="px-2 py-1.5 text-center font-medium"><Tip text="Tildado: el pago se calcula sobre la OC con el % y los días de la derecha. Sin tildar: el término de Odoo, sobre la factura." className="cursor-help border-b border-dotted border-slate-600">Sobre la OC</Tip></th>
                <th className="px-2 py-1.5 text-right font-medium"><Tip text="% del total de la OC que se paga en el mes en que se emite." className="cursor-help border-b border-dotted border-slate-600">% al emitir</Tip></th>
                <th className="px-2 py-1.5 text-right font-medium"><Tip text="El resto (100 % − el % al emitir) se paga estos días antes de que llegue la mercadería (cuando sale del puerto). 0 = al llegar." className="cursor-help border-b border-dotted border-slate-600">Saldo: días antes de llegar</Tip></th>
                <th className="px-2 py-1.5 text-left font-medium">Cargado</th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const v = valor(p.proveedor);
                const c = cargadas.get(clave(p.proveedor));
                const s = sucio(p.proveedor);
                return (
                  <tr key={p.proveedor} className={`border-b border-slate-800/60 ${v.sobreOc ? 'bg-accent-amber/5' : ''}`}>
                    <td className="max-w-72 truncate px-2 py-1 text-slate-200" title={p.proveedor}>{p.proveedor}</td>
                    <td className="px-2 py-1 text-slate-400">{p.terminoOdoo || '—'}</td>
                    <td className="px-2 py-1 text-slate-400">{p.origenes.join(', ')}</td>
                    <td className="px-2 py-1 text-right text-slate-400">{p.insumos}</td>
                    <td className="px-2 py-1 text-center"><input type="checkbox" disabled={!editable} checked={v.sobreOc} onChange={(e) => cambiar(p.proveedor, { sobreOc: e.target.checked })} aria-label={`Condición sobre la OC para ${p.proveedor}`} /></td>
                    <td className="px-2 py-1 text-right"><input className={INPUT} inputMode="decimal" disabled={!editable || !v.sobreOc} value={v.pctOc} onChange={(e) => cambiar(p.proveedor, { pctOc: e.target.value })} aria-label="% al emitir la OC" /> %</td>
                    <td className="px-2 py-1 text-right"><input className={INPUT} inputMode="numeric" disabled={!editable || !v.sobreOc} value={v.diasAntesLlegada} onChange={(e) => cambiar(p.proveedor, { diasAntesLlegada: e.target.value })} aria-label="Días antes de la llegada" /> d</td>
                    <td className="whitespace-nowrap px-2 py-1 text-slate-500">{c?.sobreOc ? `${c.actualizadoPor ?? '—'}${c.actualizadoEn ? ` · ${new Date(c.actualizadoEn).toLocaleDateString('es-AR')}` : ''}` : '—'}</td>
                    <td className="px-2 py-1 text-right">
                      {editable && s && (
                        <button type="button" disabled={guardando === p.proveedor} onClick={() => void guardar(p.proveedor)} className="rounded border border-sky-600 px-2 py-0.5 text-xs text-sky-300 hover:bg-sky-900/40 disabled:opacity-50">
                          {guardando === p.proveedor ? 'Guardando…' : v.sobreOc ? 'Guardar' : 'Quitar'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
