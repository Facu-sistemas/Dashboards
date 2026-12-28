import { useState } from 'react';
import { calcularPlanMai, corta, enPlan, libre, sumarDia, type MaiPedido } from '@/lib/espumado-mai';
import { Aviso, Btn, Card, NumInput, Sw, Ayuda, fkg, inputCls, num, tdCls, thCls, useMai } from './contexto';

const nomDia = (x: string) => new Date(`${x}T12:00:00Z`).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' });

function esc(t: string): string {
  return t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

export default function PlanVista() {
  const { sk, st, mutar, ui, setUi, hoy, stock, ideal, corteDe, skIdx, vivo } = useMai();
  const [aviso, setAviso] = useState('');

  /* días del rango sin domingos, hasta 12 */
  const R: string[] = [];
  for (let d = ui.desde; d <= ui.hasta && R.length < 12; d = sumarDia(d, 1)) if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) R.push(d);
  const N = R.length;
  const clave = ui.desde + ui.hasta;

  const selector = (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
        Cortes de poliéster desde
        <input type="date" className={inputCls} value={ui.desde} onChange={(e) => e.target.value && setUi({ desde: e.target.value, hasta: ui.hasta < e.target.value ? e.target.value : ui.hasta })} />
        hasta
        <input type="date" className={inputCls} value={ui.hasta} onChange={(e) => e.target.value && setUi({ hasta: e.target.value, desde: e.target.value < ui.desde ? e.target.value : ui.desde })} />
        <b className="text-slate-100">
          {N} día{N === 1 ? '' : 's'}
        </b>
        <span className="text-xs text-slate-500">(los domingos no cuentan)</span>
      </div>
    </Card>
  );
  if (!N) return <div className="flex flex-col gap-4">{selector}<Card>Elegí un rango con al menos un día.</Card></div>;

  const P = calcularPlanMai(sk, st, stock, ideal, R, corteDe, skIdx, clave);
  const { filas, M, U, fuera, tc, T } = P;
  const ped = st.ped2 ?? [];
  const env = st.enviados[clave];
  const van = ped.filter((p) => enPlan(p, clave, st.enviados));
  const tarde = env ? ped.filter(libre) : [];
  const lp = (a: MaiPedido[]) => a.map((p) => `${p.cli} · ${num(p.q)} ${p.i === '' ? p.col : sk[p.i]!.c}`).join(' | ');
  const visibles = ui.solo ? filas.filter((r) => r.c + r.va + r.a + r.v || r.k || r.pv) : filas;

  const lim = (n: string, q: number, m: number) => (
    <span className={q > m ? 'font-semibold text-status-red' : ''} title={`Usado ${q} de ${m} permitidos para ${N} día${N === 1 ? '' : 's'}`}>
      {n}: {q} / {m}
    </span>
  );

  const copiarAviso = () => {
    const v = ped.filter((p) => p.env === clave);
    const t = v.length ? `Euge, ya mandé a espumar: ${v.map((p) => `${p.cli} (${num(p.q)} ${p.i === '' ? p.col : sk[p.i]!.c})`).join(', ')}.` : 'Euge, en este espumado no van ventas.';
    navigator.clipboard?.writeText(t).then(
      () => setAviso(`Copiado: ${t}`),
      () => setAviso(t)
    );
  };

  const imprimir = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const fil = filas.filter((r) => r.c + r.va + r.a + r.v > 0);
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Plan del espumador</title><style>
body{font:13px system-ui,Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}p{margin:2px 0 12px;color:#444}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:right}th:first-child,td:first-child,th:nth-child(2),td:nth-child(2){text-align:left}tfoot td{font-weight:700}
</style></head><body><h1>Plan del espumador · cortes ${corta(R[0]!)}${N > 1 ? ' al ' + corta(R[N - 1]!) : ''}</h1><p>Impreso el ${corta(hoy)}. Total = corte + kanban a espumar + agrega + venta.</p>
<table><thead><tr><th>Color</th><th>Medida</th>${R.map((d) => `<th>Corte ${corta(d)}</th>`).join('')}<th>Kanban</th><th>Agrega</th><th>Venta</th><th>Total</th><th>Kg</th></tr></thead><tbody>${fil
      .map((r) => `<tr><td>${esc(r.x.c)}</td><td>${esc(r.x.m)}</td>${r.cs.map((q) => `<td>${q || ''}</td>`).join('')}<td>${r.va || ''}</td><td>${r.a || ''}</td><td>${r.v || ''}</td><td><b>${r.c + r.va + r.a + r.v}</b></td><td>${fkg((r.c + r.va + r.a + r.v) * r.x.kg)}</td></tr>`)
      .join('')}</tbody><tfoot><tr><td colspan="2">TOTAL</td>${tc.map((q) => `<td>${q}</td>`).join('')}<td>${T.va}</td><td>${T.a}</td><td>${T.v}</td><td>${T.t}</td><td>${fkg(T.kg)}</td></tr></tfoot></table>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`);
    w.document.close();
  };

  const origen = vivo?.corte;

  return (
    <div className="flex flex-col gap-4">
      {selector}
      {origen &&
        (origen.origen === 'hoja' ? (
          <p className="text-xs text-slate-500">
            Corte de poliéster leído en vivo de la <a className="underline hover:text-slate-300" href={origen.url} target="_blank" rel="noreferrer">hoja de Mai</a>
            {' '}(se actualiza cada minuto). Los días que la hoja no trae se completan con la planilla embebida.
          </p>
        ) : (
          <Aviso>No se pudo leer la hoja de corte ({origen.error}). Se usa lo que venía en la planilla embebida: los días nuevos pueden faltar.</Aviso>
        ))}
      {R.map((d) => {
        const c = corteDe(d);
        if (!c) return <Aviso key={d}>El {nomDia(d)} {corta(d)} no tiene corte cargado: el total puede estar incompleto.</Aviso>;
        return (
          <div key={d} className="text-xs text-slate-500">
            {c.no.length > 0 && <p>No se suma el {corta(d)}: {c.no.join(' · ')}</p>}
            {(c.avisos ?? []).length > 0 && <p className="text-status-yellow">Revisar el {corta(d)}: {(c.avisos ?? []).join(' · ')}</p>}
          </div>
        );
      })}

      <Card titulo="Ventas en este plan">
        <p className="text-sm text-slate-300">{van.length ? lp(van) : 'No hay ventas para espumar.'}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {env ? (
            <>
              <b className="text-sm text-status-green">✓ Enviado al espumador el {corta(env)}</b>
              <Btn onClick={copiarAviso}>Copiar aviso para Euge</Btn>
              <Btn
                onClick={() =>
                  mutar((s) => {
                    for (const p of s.ped2 ?? []) if (p.env === clave && !p.esp && !p.ret) p.env = '';
                    delete s.enviados[clave];
                  })
                }
              >
                Deshacer envío
              </Btn>
            </>
          ) : (
            <>
              <Btn
                on
                onClick={() =>
                  mutar((s) => {
                    for (const p of (s.ped2 ?? []).filter((x) => enPlan(x, clave, s.enviados))) {
                      p.env = clave;
                      p.envf = hoy;
                    }
                    s.enviados[clave] = hoy;
                  })
                }
              >
                Enviar al espumador
              </Btn>
              <span className="text-xs text-slate-500">Marca estas ventas como «Enviado a espumar» para que Euge lo vea.</span>
            </>
          )}
        </div>
        {aviso && <p className="mt-2 text-xs text-slate-400">{aviso}</p>}
        {tarde.length > 0 && <div className="mt-3"><Aviso>Cargadas después del envío, van en el próximo espumado: {lp(tarde)}</Aviso></div>}
      </Card>

      <Card titulo={`Límite de espumado (${N} día${N === 1 ? '' : 's'})`}>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-300">
          {lim('Total', U.tot, M.tot)} · {lim('Colchones y living', U.col, M.col)} · {lim('Cilindros', U.cil, M.cil)} · {lim('Venta', U.ven, M.ven)}
        </div>
      </Card>

      {fuera.length > 0 && (
        <Aviso>
          <b>Kanban que queda sin espumar:</b> {fuera.join(' · ')}. Si querés que se haga, escribí la cantidad en «Kanban a espumar».
        </Aviso>
      )}

      <Card titulo={`Plan del espumador · cortes ${corta(R[0]!)}${N > 1 ? ' al ' + corta(R[N - 1]!) : ''}`}>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={ui.solo} onChange={(e) => setUi({ solo: e.target.checked })} className="h-4 w-4 rounded border-slate-600 bg-slate-950" />
            Solo lo que hay que producir
          </label>
          <Btn
            onClick={() =>
              mutar((s) => {
                for (const k of Object.keys(s.kb)) if (k.startsWith(clave)) delete s.kb[k];
                for (const k of Object.keys(s.venta)) if (k.startsWith(clave)) delete s.venta[k];
              })
            }
          >
            Volver al automático
          </Btn>
          <Btn onClick={imprimir}>Imprimir</Btn>
        </div>
        <Ayuda>
          Total = corte + kanban a espumar + agrega + venta. El corte de la planilla entra siempre completo y no se puede cambiar; solo elegís el kanban: se completa hasta el límite, primero amarillo, rosado, azul, naranja y gris oscuro (P1 a P5), después lo que está más lejos del ideal. Borde de color = cantidad elegida a mano; no mueve las demás, y si te pasás del límite queda en rojo.
        </Ayuda>
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-slate-950/50 text-xs text-slate-400">
              <tr>
                <th className={`${thCls} text-left`}>Color</th>
                <th className={`${thCls} text-left`}>Medida</th>
                {R.map((d) => (
                  <th key={d} className={`${thCls} text-right`} title={`Bloques que necesita el corte de poliéster del ${corta(d)}, según la hoja de Mai.`}>Corte {corta(d)}</th>
                ))}
                <th className={`${thCls} text-right`} title="Bloques que hay hoy (planilla + lo cargado en la web).">Stock</th>
                <th className={`${thCls} text-right`} title="Stock ideal que cubre 2 días (ver «Stock ideal»).">Ideal</th>
                <th className={`${thCls} text-right`} title="Ideal − stock + lo ya espumado para ventas que todavía no se retiró.">Kanban sugiere</th>
                <th className={`${thCls} text-right`} title="Lo que se manda a espumar. Automático hasta el límite; si lo escribís, pisa el automático.">Kanban a espumar</th>
                <th className={`${thCls} text-right`} title="Bloques que se suman a mano al plan.">Agrega</th>
                <th className={`${thCls} text-right`} title="Pedidos de venta de block en este plan (editable).">Venta</th>
                <th className={`${thCls} text-right`} title="Corte + kanban a espumar + agrega + venta.">Total</th>
                <th className={`${thCls} text-right`} title="Total × kg por bloque de la tabla de medidas.">Kg</th>
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {visibles.map((r) => {
                const t = r.c + r.va + r.a + r.v;
                return (
                  <tr key={r.i} className={`border-t border-slate-800/60 ${r.va < r.k ? 'bg-status-red/10' : ''}`}>
                    <td className={tdCls}><Sw c={r.x.c} />{r.x.c}</td>
                    <td className={tdCls}>{r.x.m}</td>
                    {r.cs.map((q, j) => <td key={j} className={`${tdCls} text-right`}>{q || '·'}</td>)}
                    <td className={`${tdCls} text-right`}>{stock[r.i]}</td>
                    <td className={`${tdCls} text-right text-slate-500`}>{ideal[r.i]}</td>
                    <td className={`${tdCls} text-right`}>
                      {r.k || '·'}
                      {r.p < 99 && <span className="ml-1 rounded bg-slate-700 px-1 text-[10px] text-slate-100" title="Prioridad">P{r.p + 1}</span>}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      {r.k ? (
                        <NumInput
                          value={r.va}
                          className={r.man != null ? '!border-brand-500 !border-2' : ''}
                          onCommit={(v) => mutar((s) => { if (v === null) delete s.kb[clave + r.i]; else s.kb[clave + r.i] = v; })}
                        />
                      ) : '·'}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      <NumInput value={r.a} vacioSiCero onCommit={(v) => mutar((s) => { if (v === null) delete s.agrega[r.i]; else s.agrega[r.i] = v; })} />
                    </td>
                    <td className={`${tdCls} text-right`}>
                      <NumInput value={r.v} vacioSiCero title={`Pedidos de venta: ${r.pv}`} onCommit={(v) => mutar((s) => { if (v === null) delete s.venta[clave + r.i]; else s.venta[clave + r.i] = v; })} />
                    </td>
                    <td className={`${tdCls} text-right font-semibold`}>{t}</td>
                    <td className={`${tdCls} text-right`}>{fkg(t * r.x.kg)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-slate-600 font-semibold text-slate-100">
              <tr>
                <td className={tdCls} colSpan={2}>TOTAL</td>
                {tc.map((q, j) => <td key={j} className={`${tdCls} text-right`}>{q}</td>)}
                <td /><td />
                <td className={`${tdCls} text-right`}>{T.k}</td>
                <td className={`${tdCls} text-right`}>{T.va}</td>
                <td className={`${tdCls} text-right`}>{T.a}</td>
                <td className={`${tdCls} text-right`}>{T.v}</td>
                <td className={`${tdCls} text-right`}>{T.t}</td>
                <td className={`${tdCls} text-right`}>{fkg(T.kg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
