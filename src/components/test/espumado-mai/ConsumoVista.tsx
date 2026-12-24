import { consumoPorArea } from '@/lib/espumado-mai';
import { Btn, Card, Sw, fkg, inputCls, tdCls, thCls, useMai } from './contexto';

const AC = ['#2a78d6', '#eb6834', '#1baf7a'];
const AN = ['Colchones', 'Living', 'Ventas'];
const PERIODOS: [string, string][] = [['2026-10-01', 'Octubre a hoy'], ['2026-10', 'Octubre'], ['2026-11', 'Noviembre'], ['2026-12', 'Diciembre']];

export default function ConsumoVista() {
  const { sk, dias, ui, setUi } = useMai();
  const { m } = consumoPorArea(sk, dias, ui.desdeC);
  const T = [0, 1, 2].map((k) => m.reduce((a, x) => a + x[k]!, 0));
  const tt = T[0]! + T[1]! + T[2]!;
  const rows = sk.map((x, i) => ({ i, t: m[i]![0]! + m[i]![1]! + m[i]![2]! })).filter((r) => r.t).sort((a, b) => b.t - a.t);

  const g: Record<string, { c: string; v: number[] }> = {};
  sk.forEach((x, i) => {
    const n = ui.porMed ? `${x.c} · ${x.m}` : x.c;
    g[n] ??= { c: x.c, v: [0, 0, 0] };
    m[i]!.forEach((q, k) => (g[n]!.v[k]! += q));
  });
  const L = Object.entries(g).map(([n, o]) => ({ n, ...o, t: o.v[0]! + o.v[1]! + o.v[2]! })).filter((o) => o.t).sort((a, b) => b.t - a.t);
  const mx = Math.max(1, ...L.map((o) => o.t));

  return (
    <Card titulo="Consumo por área">
      <select className={inputCls} value={ui.desdeC} onChange={(e) => setUi({ desdeC: e.target.value })}>
        {PERIODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <p className="my-3 text-sm text-slate-300">
        {AN.map((n, k) => (
          <span key={n} className="mr-4"><b className="text-slate-100">{n}</b>: {T[k]} bloques ({tt ? ((T[k]! / tt) * 100).toFixed(1).replace('.', ',') : 0} %)</span>
        ))}
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Btn on={!ui.porMed} onClick={() => setUi({ porMed: false })}>Por color</Btn>
        <Btn on={ui.porMed} onClick={() => setUi({ porMed: true })}>Por color y medida</Btn>
        <span className="ml-3 flex gap-4 text-xs text-slate-400">
          {AN.map((n, k) => <span key={n}><span className="mr-1.5 inline-block h-3 w-3 rounded-sm align-middle" style={{ background: AC[k] }} />{n}</span>)}
        </span>
      </div>
      <div>
        {L.map((o) => (
          <div key={o.n} className="my-2 grid items-center gap-2 text-sm md:grid-cols-[230px_1fr]">
            <span className="text-slate-300"><Sw c={o.c} />{o.n}</span>
            <div className="flex h-5 items-center gap-0.5">
              {o.v.map((q, k) => q ? <i key={k} className="h-5 min-w-[2px] first:rounded-l last:rounded-r" style={{ width: `${(q / mx) * 85}%`, background: AC[k] }} title={`${o.n} - ${AN[k]}: ${q} bloques`} /> : null)}
              <b className="ml-1.5 whitespace-nowrap tabular-nums text-slate-100">{o.t}</b>
            </div>
          </div>
        ))}
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-300">Ver los números en tabla</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-slate-950/50 text-xs text-slate-400">
              <tr>
                <th className={`${thCls} text-left`}>Color</th><th className={`${thCls} text-left`}>Medida</th>
                {['Colchones', 'Living', 'Ventas', 'Total'].map((h) => <th key={h} className={`${thCls} text-right`}>{h}</th>)}
                <th className={`${thCls} text-right`} title="Total × kg por bloque.">Kg</th>
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {rows.map(({ i, t }) => (
                <tr key={i} className="border-t border-slate-800/60">
                  <td className={tdCls}><Sw c={sk[i]!.c} />{sk[i]!.c}</td><td className={tdCls}>{sk[i]!.m}</td>
                  <td className={`${tdCls} text-right`}>{m[i]![0]}</td><td className={`${tdCls} text-right`}>{m[i]![1]}</td><td className={`${tdCls} text-right`}>{m[i]![2]}</td>
                  <td className={`${tdCls} text-right font-semibold`}>{t}</td><td className={`${tdCls} text-right`}>{fkg(t * sk[i]!.kg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
