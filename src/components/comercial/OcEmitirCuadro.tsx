// «OC a emitir (mes en que se pide)»: cuadro que estaba en Compras > Plan de ventas y compras MP, ahora en Compras > Facturación.
// Mismos datos que el Plan (/api/plan-compras-mp), sobre todos los insumos (sin los filtros del Plan).
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import Tip from '@/components/shared/Tip';
import type { CompraTipo, PlanComprasMp } from '@/lib/plan-compras-mp-tipos';

const M = (x: number) => (x / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const TIP_OC = 'OC a emitir: la compra de cada mes corrida un lead time hacia atrás. Lo que llega en el mes m se pide en m − lead time; lo que ya no llega a tiempo se pide en el primer mes. En $ = unidades × costo. Sale de Compras > Plan de ventas y compras MP, sobre todos los insumos (materia prima y reventa).';
const TIP_TIPO: Record<string, string> = {
  Total: 'Suma de compras en +, en − e importación.',
  'Compras en +': 'Con IVA, OC en Frontera Living. Sale de lo que Compras cargó para cada proveedor; el proveedor es el primero de Odoo.',
  'Compras en −': 'OC sin IVA, que se facturan en la compañía Presupuesto. Sale de lo que Compras cargó para cada proveedor.',
  Importación: 'China y Brasil. Sale de lo que Compras cargó para cada proveedor.',
};
const TIPOS: [string, CompraTipo | undefined][] = [['Total', undefined], ['Compras en +', '+'], ['Compras en −', '−'], ['Importación', 'Importación']];

function Cuadro() {
  const q = useApiQuery<PlanComprasMp>(['plan-compras-mp'], '/api/plan-compras-mp');
  const data = q.data;
  if (q.error && !data) return <p className="text-sm text-red-400">No se pudo leer el plan de compras: {String((q.error as Error).message)}</p>;
  if (!data) return <p className="text-sm text-slate-400">Leyendo el plan de compras de Odoo… puede tardar un minuto la primera vez.</p>;
  const meses = data.meses;
  const nm = meses.length;
  const anioFin = meses[nm - 1]!.mes.slice(0, 4);
  const idxAnio = meses.map((m, i) => (m.mes.slice(0, 4) === anioFin ? i : -1)).filter((i) => i >= 0);
  const enAnio = (v: number[]) => idxAnio.reduce((s, i) => s + (v[i] ?? 0), 0);
  const porMes = (t?: CompraTipo) => meses.map((_, i) => data.filas.filter((f) => !t || f.compraTipo === t).reduce((s, f) => s + (f.ocEmitirPesos[i] ?? 0), 0));

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-800">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-800 bg-slate-900/60">
            <th className="px-2 py-1.5 text-left text-xs font-medium text-slate-400">Concepto ($M)</th>
            {meses.map((m) => <th key={m.mes} className="px-2 py-1.5 text-right text-xs font-medium text-slate-400">{m.etiqueta}</th>)}
            <th className="px-2 py-1.5 text-right text-xs font-medium text-slate-400">Total {anioFin}</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          <tr className="border-b border-slate-800 bg-slate-900/40">
            <td colSpan={nm + 2} className="px-2 py-1.5 text-xs font-semibold text-slate-300"><Tip text={TIP_OC} className="cursor-help border-b border-dotted border-slate-600">OC a emitir (mes en que se pide)</Tip></td>
          </tr>
          {TIPOS.map(([l, t]) => {
            const v = porMes(t);
            return (
              <tr key={l} className="border-b border-slate-800/60">
                <td className={`whitespace-nowrap px-2 py-1.5 ${t ? 'pl-5 text-slate-400' : 'font-medium text-slate-200'}`}><Tip text={TIP_TIPO[l]!} className="cursor-help border-b border-dotted border-slate-600">{l}</Tip></td>
                {v.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(v))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function OcEmitirCuadro() {
  return (
    <QueryProvider>
      <Cuadro />
    </QueryProvider>
  );
}
