import { useState } from 'react';
import { KGV, corta, estadoPedido, type MaiPedido } from '@/lib/espumado-mai';
import { Btn, Card, Ayuda, fkg, inputCls, num, tdCls, thCls, useMai } from './contexto';

const MESES: [string, string][] = [['10/26', 'Octubre'], ['11/26', 'Noviembre'], ['12/26', 'Diciembre']];

export default function VentaVista() {
  const { sk, st, mutar, ui, setUi, hoy, stock, iVenta, clientes, cortesComunes } = useMai();
  const ped = st.ped2 ?? [];
  const [f, setF] = useState({ ped: hoy, cli: '', col: '', q: '1', corte: '', ent: '' });
  const [err, setErr] = useState('');

  const orden = (p: MaiPedido) => (p.ret ? 4 : p.cor ? 3 : p.esp ? 2 : p.env ? 1 : 0);
  const pend = ped.filter((p) => !p.hist && !p.ret).sort((a, b) => orden(a) - orden(b) || (a.p || '').localeCompare(b.p || ''));
  const colorDe = (p: MaiPedido) => (p.i === '' ? p.col : sk[p.i]!.c);
  const kgNuevo = f.col === '' ? 0 : (KGV[sk[+f.col]!.c] ?? 0) * (+f.q || 0);

  const cambiar = (id: string, fn: (p: MaiPedido) => void) => mutar((s) => { const p = s.ped2?.find((x) => x.id === id); if (p) fn(p); });

  const guardar = () => {
    const q = +f.q;
    if (!f.cli.trim() || f.col === '' || !(q > 0)) return setErr('Falta cliente, color o cantidad.');
    setErr('');
    const i = +f.col;
    mutar((s) => {
      s.ped2 ??= [];
      s.ped2.push({
        id: `n${Date.now()}`, hist: 0, p: f.ped, cli: f.cli.trim(), col: sk[i]!.c, i, q, kg: +((KGV[sk[i]!.c] ?? 0) * q).toFixed(2),
        corte: f.corte, e: f.ent, h: '', mes: '', env: '', esp: 0, cor: '', ret: '',
      });
    });
    setF({ ...f, cli: '', q: '1', corte: '', ent: '' });
  };

  const fe = (p: MaiPedido) => p.ret || p.e || p.p;
  const H = ped
    .filter((p) => (p.hist || p.ret) && (p.ret ? p.ret.slice(5, 7) : p.mes.slice(0, 2)) === ui.vMes.slice(0, 2))
    .sort((a, b) => fe(b).localeCompare(fe(a)));

  const paso = (p: MaiPedido) => {
    if (p.ret) return null;
    if (p.esp && p.cor)
      return (
        <Btn
          on
          onClick={() => {
            const h = p.i === '' ? 0 : (stock[p.i] ?? 0);
            if (p.i !== '' && p.q > h && !window.confirm(`Hay ${num(h)} en stock y vas a entregar ${num(p.q)}. ¿Guardar igual?`)) return;
            cambiar(p.id, (x) => (x.ret = hoy));
          }}
        >
          Retiró el cliente
        </Btn>
      );
    if (p.esp) return <span className="text-xs text-slate-500">Falta la fecha de entrega</span>;
    return <Btn onClick={() => cambiar(p.id, (x) => { x.esp = 1; x.cor = x.e; })}>Ya está espumado</Btn>;
  };

  const atras = (p: MaiPedido) =>
    cambiar(p.id, (x) => {
      if (x.ret) x.ret = '';
      else if (x.esp) { x.esp = 0; x.cor = ''; }
      else x.env = '';
    });

  return (
    <div className="flex flex-col gap-4">
      <Card titulo="Nuevo pedido">
        <Ayuda>Block 188 x 276. Los kg se completan solos.</Ayuda>
        <div className="flex flex-wrap items-end gap-3 text-xs text-slate-400">
          <label className="flex flex-col gap-1">Fecha<input type="date" className={inputCls} value={f.ped} onChange={(e) => setF({ ...f, ped: e.target.value })} /></label>
          <label className="flex flex-col gap-1">Cliente<input className={inputCls} list="mai-clis" value={f.cli} onChange={(e) => setF({ ...f, cli: e.target.value })} /></label>
          <label className="flex flex-col gap-1">Color
            <select className={inputCls} value={f.col} onChange={(e) => setF({ ...f, col: e.target.value })}>
              <option value="">elegir…</option>
              {iVenta.map((i) => <option key={i} value={i}>{sk[i]!.c}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">Bloques<input type="number" min={0.5} step={0.5} className={`${inputCls} w-20`} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
          <b className="pb-2 text-sm text-slate-200" title="Bloques × peso con cáscara del color">{fkg(kgNuevo)} kg</b>
          <label className="flex flex-col gap-1">Detalle de corte<input className={`${inputCls} w-72`} list="mai-cortes" value={f.corte} onChange={(e) => setF({ ...f, corte: e.target.value })} /></label>
          <label className="flex flex-col gap-1">Entrega pactada<input type="date" className={inputCls} value={f.ent} onChange={(e) => setF({ ...f, ent: e.target.value })} /></label>
          <Btn on onClick={guardar}>Guardar pedido</Btn>
        </div>
        {err && <p className="mt-2 text-sm text-status-red">{err}</p>}
        <datalist id="mai-clis">{clientes.map((c) => <option key={c} value={c} />)}</datalist>
        <datalist id="mai-cortes">{cortesComunes.map((c) => <option key={c} value={c} />)}</datalist>
      </Card>

      <Card titulo="Seguimiento de pedidos">
        <Ayuda>Pendiente → Enviado a espumar → En corte → Entregado. La fecha de entrega es la que carga Euge (se puede corregir). Al marcar el retiro se descuenta del stock.</Ayuda>
        {pend.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm tabular-nums">
              <thead className="bg-slate-950/50 text-xs text-slate-400">
                <tr>
                  {['Pedido', 'Cliente', 'Bloques', 'Color', 'Kg', 'Detalle', 'Entrega', 'Estado', 'Siguiente paso', ''].map((h) => <th key={h} className={thCls}>{h}</th>)}
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {pend.map((p) => (
                  <tr key={p.id} className="border-t border-slate-800/60">
                    <td className={tdCls}>{p.p ? corta(p.p) : ''}</td>
                    <td className={tdCls}>{p.cli}</td>
                    <td className={tdCls}>{num(p.q)}</td>
                    <td className={tdCls}>{colorDe(p)}</td>
                    <td className={tdCls}>{p.kg ? fkg(p.kg) : '·'}</td>
                    <td className={`${tdCls} max-w-xs whitespace-normal text-slate-400`}>{p.corte}</td>
                    <td className={tdCls}><input type="date" className={`${inputCls} !py-1`} value={p.e} onChange={(e) => cambiar(p.id, (x) => { x.e = e.target.value; if (x.esp) x.cor = e.target.value; })} /></td>
                    <td className={`${tdCls} font-semibold`}>{estadoPedido(p)}</td>
                    <td className={tdCls}>{paso(p)}</td>
                    <td className={tdCls}>
                      {orden(p) ? <Btn onClick={() => atras(p)}>Deshacer</Btn> : p.id[0] === 'n' ? <Btn onClick={() => mutar((s) => { s.ped2 = (s.ped2 ?? []).filter((x) => x.id !== p.id); })}>Borrar</Btn> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-400">No hay pedidos en curso.</p>
        )}
      </Card>

      <Card titulo="Entregados">
        <select className={inputCls} value={ui.vMes} onChange={(e) => setUi({ vMes: e.target.value })}>
          {MESES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <p className="my-2 text-sm text-slate-300">
          <b>{H.length}</b> pedidos · <b>{num(H.reduce((a, p) => a + p.q, 0))}</b> bloques · <b>{fkg(H.reduce((a, p) => a + p.kg, 0))}</b> kg
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <thead className="bg-slate-950/50 text-xs text-slate-400">
              <tr>{['Entregado', 'Cliente', 'Bloques', 'Color', 'Kg', 'Detalle', ''].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr>
            </thead>
            <tbody className="text-slate-200">
              {H.map((p) => (
                <tr key={p.id} className="border-t border-slate-800/60">
                  <td className={tdCls}>{p.ret ? corta(p.ret) : p.e ? corta(p.e) : '·'}</td>
                  <td className={tdCls}>{p.cli}</td>
                  <td className={tdCls}>{num(p.q)}</td>
                  <td className={tdCls}>{p.hist || p.i === '' ? p.col : sk[p.i]!.c}</td>
                  <td className={tdCls}>{fkg(p.kg)}</td>
                  <td className={`${tdCls} max-w-xs whitespace-normal text-slate-400`}>{p.corte}</td>
                  <td className={tdCls}>{p.ret ? <Btn onClick={() => atras(p)}>Deshacer</Btn> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
