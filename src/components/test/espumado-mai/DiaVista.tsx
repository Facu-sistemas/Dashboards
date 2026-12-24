import { TIPOS_CARGA } from '@/lib/espumado-mai';
import { Card, Sw, fkg, inputCls, tdCls, useMai } from './contexto';

export default function DiaVista() {
  const { sk, dias, ui, setUi } = useMai();
  const d = dias.find((x) => x.f === ui.diaSel) ?? (ui.diaSel ? null : dias[dias.length - 1]);
  const nom = (i: number) => <><td className={tdCls}><Sw c={sk[i]!.c} />{sk[i]!.c}</td><td className={tdCls}>{sk[i]!.m}</td></>;

  return (
    <div className="flex flex-col gap-4">
      <Card titulo="Lo cargado por día">
        <input type="date" className={inputCls} value={ui.diaSel ?? dias[dias.length - 1]!.f} onChange={(e) => setUi({ diaSel: e.target.value })} />
      </Card>
      {!d ? (
        <Card>Ese día no tiene carga.</Card>
      ) : (
        <>
          {TIPOS_CARGA.map((t, k) => {
            const m: Record<number, number> = {};
            d.m.forEach((e) => { if (e[k + 1]) m[e[0]!] = (m[e[0]!] ?? 0) + e[k + 1]!; });
            const is = Object.keys(m).map(Number);
            if (!is.length) return null;
            return (
              <Card key={t} titulo={k === 0 ? 'Producción (espumada)' : `Transferencia · ${t}`}>
                <table className="w-full text-sm tabular-nums">
                  <tbody className="text-slate-200">
                    {is.map((i) => (
                      <tr key={i} className="border-t border-slate-800/60 first:border-0">{nom(i)}<td className={`${tdCls} text-right`}>{m[i]}</td><td className={`${tdCls} text-right text-slate-400`}>{fkg(m[i]! * sk[i]!.kg)} kg</td></tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-600 font-semibold text-slate-100">
                    <tr><td className={tdCls} colSpan={2}>TOTAL</td><td className={`${tdCls} text-right`}>{is.reduce((a, i) => a + m[i]!, 0)}</td><td className={`${tdCls} text-right`}>{fkg(is.reduce((a, i) => a + m[i]! * sk[i]!.kg, 0))} kg</td></tr>
                  </tfoot>
                </table>
              </Card>
            );
          })}
          {Object.keys(d.a).length > 0 && (
            <Card titulo="Stock corregido por conteo">
              <table className="w-full text-sm">
                <tbody className="text-slate-200">
                  {Object.keys(d.a).map((i) => <tr key={i} className="border-t border-slate-800/60 first:border-0">{nom(+i)}<td className={tdCls}>quedó en {d.a[i]}</td></tr>)}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
