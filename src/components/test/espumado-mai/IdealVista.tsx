import { sugerirIdeal } from '@/lib/espumado-mai';
import { Btn, Card, Ayuda, Sw, tdCls, thCls, useMai } from './contexto';

export default function IdealVista() {
  const { sk, dias, ideal, ui, setUi, mutar } = useMai();
  const sg = sugerirIdeal(sk, dias, ui.modo);
  let A = 0;
  let B = 0;
  const rows = sk.map((x, i) => {
    const { q, pares } = sg[i]!;
    if (!ideal[i] && !q) return null;
    A += ideal[i]!;
    B += q;
    const falta = (v: number) => (pares.length ? Math.round((pares.filter((p) => p > v).length / pares.length) * 100) : 0);
    const dif = q - ideal[i]!;
    return (
      <tr key={i} className="border-t border-slate-800/60">
        <td className={tdCls}><Sw c={x.c} />{x.c}</td><td className={tdCls}>{x.m}</td>
        <td className={`${tdCls} text-right`}>{ideal[i]}</td><td className={`${tdCls} text-right font-semibold`}>{q}</td>
        <td className={`${tdCls} text-right`}>{dif > 0 ? '+' : ''}{dif}</td>
        <td className={`${tdCls} text-right`}>{falta(ideal[i]!)} %</td><td className={`${tdCls} text-right`}>{falta(q)} %</td>
      </tr>
    );
  });
  return (
    <Card titulo="Stock ideal para cubrir 2 días">
      <div className="mb-2 flex flex-wrap gap-2">
        <Btn on={ui.modo === 'p90'} onClick={() => setUi({ modo: 'p90' })}>Cubrir 9 de cada 10 veces</Btn>
        <Btn on={ui.modo === 'prom'} onClick={() => setUi({ modo: 'prom' })}>Promedio de 2 días</Btn>
      </div>
      <Ayuda>
        Calculado con los últimos 3 meses (colchones + living + ventas). «No alcanzaba» = porcentaje de veces que lo consumido en 2 días seguidos de carga superó ese stock. El ideal no cambia solo: cambia si tocás «Actualizar». Revisalo cada 3 meses.
      </Ayuda>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="bg-slate-950/50 text-xs text-slate-400">
            <tr>
              <th className={`${thCls} text-left`}>Color</th><th className={`${thCls} text-left`}>Medida</th>
              <th className={`${thCls} text-right`}>Actual</th><th className={`${thCls} text-right`}>Sugerido</th><th className={`${thCls} text-right`}>Dif.</th>
              <th className={`${thCls} text-right`} title="Porcentaje de veces que el stock ideal actual no alcanzó para 2 días.">Actual no alcanzaba</th>
              <th className={`${thCls} text-right`} title="Porcentaje de veces que el sugerido no habría alcanzado.">Sugerido no alcanzaba</th>
            </tr>
          </thead>
          <tbody className="text-slate-200">{rows}</tbody>
          <tfoot className="border-t-2 border-slate-600 font-semibold text-slate-100">
            <tr><td className={tdCls} colSpan={2}>TOTAL</td><td className={`${tdCls} text-right`}>{A}</td><td className={`${tdCls} text-right`}>{B}</td><td className={`${tdCls} text-right`}>{B - A}</td><td /><td /></tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-3 flex gap-2">
        <Btn on onClick={() => window.confirm('¿Actualizar el stock ideal al sugerido?') && mutar((s) => { s.ideal = sugerirIdeal(sk, dias, ui.modo).map((x) => x.q); })}>Actualizar al sugerido</Btn>
        <Btn onClick={() => mutar((s) => { s.ideal = null; })}>Volver al de la planilla</Btn>
      </div>
    </Card>
  );
}
