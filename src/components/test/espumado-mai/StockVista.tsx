import { Card, Sw, fkg, useMai } from './contexto';

export default function StockVista() {
  const { sk, stock, ideal } = useMai();
  const colores = [...new Set(sk.map((x) => x.c))];
  const max = Math.max(1, ...stock, ...ideal);
  let U = 0;
  let K = 0;

  const cards = colores.map((c) => {
    const is = sk.map((_, i) => i).filter((i) => sk[i]!.c === c && (stock[i] || ideal[i]));
    if (!is.length) return null;
    const u = is.reduce((a, i) => a + (stock[i] ?? 0), 0);
    const k = is.reduce((a, i) => a + (stock[i] ?? 0) * sk[i]!.kg, 0);
    U += u;
    K += k;
    return (
      <div key={c} className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="mb-2 flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
          <div className="text-sm font-semibold text-slate-100">
            <Sw c={c} />{c}
            <div className="text-xs font-normal text-slate-500">{u} bloque{u === 1 ? '' : 's'}</div>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold tabular-nums text-slate-100" title="Bloques × kg por unidad de la tabla de medidas.">{fkg(k)} kg</div>
          </div>
        </div>
        {is.map((i) => {
          const baja = (stock[i] ?? 0) < (ideal[i] ?? 0);
          return (
            <div key={i} className="my-1.5 grid grid-cols-[72px_1fr_88px] items-center gap-2 text-sm">
              <span className="text-slate-400">{sk[i]!.m}</span>
              <div className="relative h-3.5 rounded-sm bg-slate-800" title={`Hay ${stock[i]}, ideal ${ideal[i]}`}>
                <i className={`absolute inset-y-0 left-0 rounded-r ${baja ? 'bg-status-red' : 'bg-slate-500'}`} style={{ width: `${(Math.max(0, stock[i] ?? 0) / max) * 100}%` }} />
                {!!ideal[i] && <u className="absolute -bottom-0.5 -top-0.5 w-0.5 bg-slate-100 no-underline" style={{ left: `${((ideal[i] ?? 0) / max) * 100}%` }} />}
              </div>
              <span className="tabular-nums text-slate-100">
                <b>{stock[i]}</b>
                {baja && <span className="ml-1 text-xs font-semibold text-status-red">⚠ -{(ideal[i] ?? 0) - (stock[i] ?? 0)}</span>}
              </span>
            </div>
          );
        })}
      </div>
    );
  });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="text-lg text-slate-100">
          <b>{U}</b> bloques · <b>{fkg(K)}</b> kg en Poliéster
        </div>
        <p className="mt-1 text-xs text-slate-500">Barra = lo que hay. Raya clara = stock ideal. Rojo ⚠ = por debajo del ideal (y cuántos faltan).</p>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cards}</div>
    </div>
  );
}
