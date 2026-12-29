import { useEffect, useState } from 'react';
import { TIPOS_CARGA, corta } from '@/lib/espumado-mai';
import { Btn, Card, Ayuda, Sw, fkg, inputCls, tdCls, thCls, useMai } from './contexto';

/** Los botones de «Qué vas a cargar»: 3 = venta (lo que transfiere Winny); el conteo físico es el 5. */
const BOTONES = [0, 1, 2, 3, 4, 5];

export default function CargarVista() {
  const { sk, st, mutar, ui, setUi, stock, dias } = useMai();
  const [cant, setCant] = useState<Record<number, string>>({});
  useEffect(() => setCant({}), [ui.colSel, ui.tipoSel]);

  const colores = [...new Set(sk.map((x) => x.c))];
  const lista = st.cargas.map((c, n) => [c, n] as const).filter(([c]) => c.f === ui.fechaSel);
  const dia = dias.find((d) => d.f === ui.fechaSel);

  /* producción del día por color: bloques y kg teóricos (bloques × kg por unidad) */
  const prod: Record<number, number> = {};
  dia?.m.forEach((e) => {
    if (e[1]) prod[e[0]!] = (prod[e[0]!] ?? 0) + e[1];
  });
  const pc: Record<string, [number, number]> = {};
  for (const i in prod) {
    const c = sk[+i]!.c;
    pc[c] ??= [0, 0];
    pc[c][0] += prod[i]!;
    pc[c][1] += prod[i]! * sk[+i]!.kg;
  }
  /* transferido del día (colchones + living + venta) por color, en bloques y kg teóricos */
  const tr: Record<string, [number, number]> = {};
  dia?.m.forEach((e) => {
    const q = (e[2] ?? 0) + (e[3] ?? 0) + (e[4] ?? 0);
    if (!q) return;
    const c = sk[e[0]!]!.c;
    tr[c] ??= [0, 0];
    tr[c][0] += q;
    tr[c][1] += q * sk[e[0]!]!.kg;
  });
  const totTr = Object.values(tr).reduce<[number, number]>((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
  const tot = Object.values(pc).reduce<[number, number]>((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);

  const guardar = () => {
    const nuevas: { i: number; q: number }[] = [];
    for (const [k, v] of Object.entries(cant)) {
      if (v === '') continue;
      const i = +k;
      const q = Math.floor(+v);
      if (q < 0 || (!q && ui.tipoSel !== 5)) continue;
      if (ui.tipoSel > 0 && ui.tipoSel < 5 && q > (stock[i] ?? 0) && !window.confirm(`${sk[i]!.c} ${sk[i]!.m}: hay ${stock[i]} en stock y vas a sacar ${q}. ¿Guardar igual?`)) continue;
      nuevas.push({ i, q });
    }
    if (!nuevas.length) return;
    mutar((s) => {
      for (const n of nuevas) s.cargas.push({ f: ui.fechaSel, t: ui.tipoSel, i: n.i, q: n.q });
    });
    setCant({});
  };

  return (
    <div className="flex flex-col gap-4">
      <Card titulo="1. Fecha y qué vas a cargar">
        <Ayuda>«Venta» es lo que transfiere Winny: descuenta del stock igual que colchones y living. Marcar un pedido como retirado en «Venta de block» no descuenta nada.</Ayuda>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className={`${inputCls} !py-2.5 text-base`} value={ui.fechaSel} onChange={(e) => e.target.value && setUi({ fechaSel: e.target.value })} />
          {BOTONES.map((k) => (
            <Btn key={k} grande on={k === ui.tipoSel} onClick={() => setUi({ tipoSel: k })}>
              {k === 5 ? 'Conteo físico' : TIPOS_CARGA[k]}
            </Btn>
          ))}
        </div>
      </Card>

      <Card titulo="2. Color">
        <div className="flex flex-wrap gap-2">
          {colores.map((c) => (
            <Btn key={c} grande on={c === ui.colSel} onClick={() => setUi({ colSel: c })}>
              <Sw c={c} />{c}
            </Btn>
          ))}
        </div>
      </Card>

      {ui.colSel && (
        <Card titulo={`3. Cantidad de bloques de ${ui.colSel}`}>
          <div className="flex flex-wrap items-end gap-3">
            {sk.map((x, i) =>
              x.c === ui.colSel ? (
                <label key={i} className="flex flex-col gap-1 text-xs text-slate-400">
                  {x.m}
                  <input type="number" min={0} className={`${inputCls} w-24 !py-2.5 text-base`} value={cant[i] ?? ''} onChange={(e) => setCant({ ...cant, [i]: e.target.value })} />
                </label>
              ) : null
            )}
            <Btn grande on onClick={guardar}>Guardar</Btn>
          </div>
          {ui.tipoSel === 5 && <p className="mt-2 text-xs text-slate-500">El conteo físico pisa el stock de ese día: desde ahí el stock sigue con lo que se cargue después.</p>}
        </Card>
      )}

      <Card titulo="Cargado en esta fecha">
        {lista.length ? (
          <table className="w-full text-sm">
            <tbody className="text-slate-200">
              {lista.map(([c, n]) => (
                <tr key={n} className="border-t border-slate-800/60 first:border-0">
                  <td className={tdCls}>{c.t === 5 ? 'Conteo físico' : TIPOS_CARGA[c.t]}</td>
                  <td className={tdCls}>{sk[c.i]!.c} {sk[c.i]!.m}</td>
                  <td className={tdCls}><b>{c.q}</b></td>
                  <td className={`${tdCls} text-right`}><Btn onClick={() => mutar((s) => void s.cargas.splice(n, 1))}>Borrar</Btn></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-slate-400">Todavía nada.</p>
        )}
      </Card>

      <Card titulo={`Kg para declarar en Odoo · producción del ${corta(ui.fechaSel)}`} className="!border-status-yellow/40">
        {tot[0] ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead className="text-xs text-slate-400">
                  <tr>
                    <th className={`${thCls} text-left`}>Color</th>
                    <th className={`${thCls} text-right`}>Bloques</th>
                    <th className={`${thCls} text-right`} title="Bloques × kg por unidad de la planilla.">Kg a declarar</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {Object.entries(pc).map(([c, x]) => (
                    <tr key={c} className="border-t border-slate-800/60">
                      <td className={tdCls}><Sw c={c} />{c}</td>
                      <td className={`${tdCls} text-right`}>{x[0]}</td>
                      <td className={`${tdCls} text-right font-semibold`}>{fkg(x[1])}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-600 font-semibold text-slate-100">
                  <tr>
                    <td className={tdCls}>TOTAL</td>
                    <td className={`${tdCls} text-right`}>{tot[0]}</td>
                    <td className={`${tdCls} text-right`}>{fkg(tot[1])} kg</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">Kg teóricos: bloques × kg por unidad de la planilla.</p>
          </>
        ) : (
          <p className="text-sm text-slate-400">Todavía no hay producción cargada en esta fecha.</p>
        )}
      </Card>

      <Card titulo={`Transferencia de block · ${corta(ui.fechaSel)}`} className="!border-status-yellow/40">
        {totTr[0] ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead className="text-xs text-slate-400">
                  <tr>
                    <th className={`${thCls} text-left`}>Color</th>
                    <th className={`${thCls} text-right`} title="Colchones + living + venta cargados en esta fecha.">Bloques</th>
                    <th className={`${thCls} text-right`} title="Bloques × kg por unidad de la planilla.">Kg transferidos</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {Object.entries(tr).map(([c, x]) => (
                    <tr key={c} className="border-t border-slate-800/60">
                      <td className={tdCls}><Sw c={c} />{c}</td>
                      <td className={`${tdCls} text-right`}>{x[0]}</td>
                      <td className={`${tdCls} text-right font-semibold`}>{fkg(x[1])}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-600 font-semibold text-slate-100">
                  <tr>
                    <td className={tdCls}>TOTAL</td>
                    <td className={`${tdCls} text-right`}>{totTr[0]}</td>
                    <td className={`${tdCls} text-right`}>{fkg(totTr[1])} kg</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">Colchones + living + venta, en kg teóricos (bloques × kg por unidad de la planilla).</p>
          </>
        ) : (
          <p className="text-sm text-slate-400">Todavía no hay transferencias cargadas en esta fecha.</p>
        )}
      </Card>
    </div>
  );
}
