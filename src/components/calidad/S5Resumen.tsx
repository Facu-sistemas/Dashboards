import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { fmtFecha, UMBRAL_AMARILLO, UMBRAL_VERDE } from './sgc-calc';
import { calcAuditoria, fmtPct2 as fmtPct, ITEMS, nombreMes, NOMBRE_S, semaforo, type NumS, type Seguimiento } from './s5-calc';
import { Chip, Kpi, Section, SEM_TEXT } from './sgc-ui';
import { PctSem } from './s5-ui';

const S_LIST: NumS[] = [1, 2, 3];

function Delta({ actual, previo }: { actual: number | null | undefined; previo: number | null | undefined }) {
  if (actual == null || previo == null) return <span className="text-slate-600">—</span>;
  const d = actual - previo;
  if (Math.abs(d) < 0.5) return <span className="text-slate-500" title="Igual que el mes anterior (±0,5 pts)">＝ igual</span>;
  return (
    <span className={d > 0 ? 'text-status-green' : 'text-status-red'} title={`Antes ${fmtPct(previo)} → ahora ${fmtPct(actual)}`}>
      {d > 0 ? '▲' : '▼'} {Math.abs(d).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pts
    </span>
  );
}

export default function S5Resumen({ seguimiento, onCargar }: { seguimiento: Seguimiento; onCargar: () => void }) {
  const theme = useChartTheme();
  const { meses, filas, promedios } = seguimiento;
  const [mesSel, setMesSel] = useState<string | null>(null);
  const [areaSel, setAreaSel] = useState<string | null>(null);
  const mes = (mesSel && meses.includes(mesSel) ? mesSel : meses[meses.length - 1]) ?? '';
  const previo = meses[meses.indexOf(mes) - 1];

  const delMes = useMemo(
    () => filas.map((f) => ({ f, p: f.meses[mes] })).filter((x) => x.p && x.p.pct !== null).sort((a, b) => b.p!.pct! - a.p!.pct!),
    [filas, mes]
  );
  const colorSem = (pct: number | null) => (semaforo(pct) === 'verde' ? theme.secondary : semaforo(pct) === 'amarillo' ? theme.warn : theme.danger);

  if (!meses.length)
    return (
      <Section title="Todavía no hay auditorías">
        <p className="text-sm text-slate-400">
          Cargá la primera en la pestaña <button onClick={onCargar} className="text-brand-400 underline">Auditorías</button> y el seguimiento se arma solo.
        </p>
      </Section>
    );

  const prom = promedios[mes] ?? null;
  const rojas = delMes.filter((x) => semaforo(x.p!.pct) === 'rojo');
  const mejor = delMes[0];
  const peor = delMes[delMes.length - 1];
  const promS = (s: NumS) => {
    const v = delMes.map((x) => x.p!.porS[s]).filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const evolucion = meses.map((m) => ({ mes: nombreMes(m), pct: promedios[m] === null ? null : Math.round(promedios[m]! * 100) / 100 }));
  const detalle = areaSel ? filas.find((f) => f.area === areaSel)?.meses[mes] : undefined;
  const tt = { background: theme.tooltipBg, border: `1px solid ${theme.tooltipBorder}`, color: theme.tooltipText, fontSize: 12 };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
        Mes:
        {meses.map((m) => (
          <button
            key={m}
            onClick={() => setMesSel(m)}
            className={`rounded-md px-2.5 py-1 text-xs transition ${m === mes ? 'bg-brand-600 font-medium text-white' : 'border border-slate-700 text-slate-300 hover:bg-slate-800'}`}
          >
            {nombreMes(m, true)}
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-500">Por área vale la última auditoría del mes</span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Promedio de planta"
          value={fmtPct(prom)}
          sem={semaforo(prom)}
          hint="Promedio simple del % de todas las áreas auditadas en el mes (equivale al PROMEDIO MENSUAL de la planilla)."
          sub={previo ? <>vs {nombreMes(previo)}: <Delta actual={prom} previo={promedios[previo]} /></> : `${delMes.length} áreas auditadas`}
        />
        <Kpi
          label="Áreas en rojo"
          value={`${rojas.length} de ${delMes.length}`}
          sem={rojas.length ? 'rojo' : 'verde'}
          hint={`Áreas con menos de ${UMBRAL_AMARILLO}% de cumplimiento en el mes.`}
          sub={rojas.slice(0, 2).map((x) => x.f.area).join(', ') || 'ninguna'}
        />
        <Kpi label="Mejor área" value={fmtPct(mejor?.p!.pct ?? null)} sem={semaforo(mejor?.p!.pct ?? null)} hint="El área con mayor % del mes." sub={mejor?.f.area} />
        <Kpi label="Peor área" value={fmtPct(peor?.p!.pct ?? null)} sem={semaforo(peor?.p!.pct ?? null)} hint="El área con menor % del mes: la primera para atacar." sub={peor?.f.area} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section title={`Cumplimiento por área · ${nombreMes(mes, true)}`} subtitle={`Verde desde ${UMBRAL_VERDE}%, amarillo desde ${UMBRAL_AMARILLO}%. Tocá una barra para ver de dónde sale.`}>
            <ResponsiveContainer width="100%" height={delMes.length * 30 + 40}>
              <BarChart data={delMes.map((x) => ({ area: x.f.area, pct: Math.round(x.p!.pct! * 100) / 100 }))} layout="vertical" margin={{ left: 8, right: 24 }}>
                <CartesianGrid stroke={theme.grid} horizontal={false} />
                <XAxis type="number" domain={[0, 100]} stroke={theme.axis} fontSize={11} tickFormatter={(v) => `${v}%`} />
                <YAxis type="category" dataKey="area" width={190} stroke={theme.axisSecondary} fontSize={11} interval={0} />
                <Tooltip contentStyle={tt} formatter={(v: number) => [fmtPct(v), 'Cumplimiento']} cursor={{ fill: theme.grid }} />
                <ReferenceLine x={UMBRAL_AMARILLO} stroke={theme.warn} strokeDasharray="4 4" />
                <ReferenceLine x={UMBRAL_VERDE} stroke={theme.secondary} strokeDasharray="4 4" />
                <Bar dataKey="pct" radius={[0, 4, 4, 0]} onClick={(d) => setAreaSel((d as { area: string }).area)} cursor="pointer">
                  {delMes.map((x) => (
                    <Cell key={x.f.area} fill={colorSem(x.p!.pct)} opacity={areaSel && areaSel !== x.f.area ? 0.45 : 1} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Section>
        </div>

        <div className="flex flex-col gap-5">
          <Section title="Por S (promedio de planta)" subtitle="Dónde está el problema: selección, orden o limpieza.">
            <div className="flex flex-col gap-3">
              {S_LIST.map((s) => (
                <div key={s} title={NOMBRE_S[s].hint}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="text-slate-300">
                      {NOMBRE_S[s].corto} · {NOMBRE_S[s].nombre}
                    </span>
                    <PctSem pct={promS(s)} />
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full rounded-full" style={{ width: `${promS(s) ?? 0}%`, background: colorSem(promS(s)) }} />
                  </div>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Evolución del promedio" subtitle="Un punto por mes cargado.">
            <ResponsiveContainer width="100%" height={150}>
              <LineChart data={evolucion} margin={{ left: -16, right: 12, top: 8 }}>
                <CartesianGrid stroke={theme.grid} />
                <XAxis dataKey="mes" stroke={theme.axis} fontSize={11} />
                <YAxis domain={[0, 100]} stroke={theme.axis} fontSize={11} tickFormatter={(v) => `${v}%`} />
                <Tooltip contentStyle={tt} formatter={(v: number) => [fmtPct(v), 'Promedio']} />
                <ReferenceLine y={UMBRAL_VERDE} stroke={theme.secondary} strokeDasharray="4 4" />
                <Line type="monotone" dataKey="pct" stroke={theme.primary} strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </Section>
        </div>
      </div>

      <Section
        title="Seguimiento por áreas"
        subtitle="Es la hoja SEGUIMIENTO POR ÁREAS, pero se arma sola con las auditorías cargadas. 1S/2S/3S son del mes seleccionado; en rojo, lo más flojo de cada área."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3 font-medium" title="Área de planta auditada (el Exterior es el promedio de sus sectores)">Área</th>
                {meses.map((m) => (
                  <th key={m} className="px-2 text-right font-medium" title={`% de cumplimiento de ${nombreMes(m, true)} (última auditoría del mes)`}>{nombreMes(m)}</th>
                ))}
                <th className="px-2 text-right font-medium" title="Cambio contra el mes anterior">Variación</th>
                {S_LIST.map((s) => (
                  <th key={s} className="px-2 text-right font-medium" title={NOMBRE_S[s].hint}>{NOMBRE_S[s].corto}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...filas].sort((a, b) => (a.meses[mes]?.pct ?? 101) - (b.meses[mes]?.pct ?? 101)).map((f) => {
                const p = f.meses[mes];
                const peorS = p ? S_LIST.reduce((m, s) => ((p.porS[s] ?? 101) < (p.porS[m] ?? 101) ? s : m), 1 as NumS) : null;
                return (
                  <tr key={f.area} onClick={() => setAreaSel(f.area)} className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40 ${areaSel === f.area ? 'bg-slate-800/60' : ''}`}>
                    <td className="py-2 pr-3 text-slate-200">{f.area}</td>
                    {meses.map((m) => (
                      <td key={m} className="px-2 text-right">{f.meses[m] ? <PctSem pct={f.meses[m]?.pct ?? null} /> : <span className="text-slate-700">—</span>}</td>
                    ))}
                    <td className="px-2 text-right text-xs">{previo && p ? <Delta actual={p.pct} previo={f.meses[previo]?.pct} /> : <span className="text-slate-600">—</span>}</td>
                    {S_LIST.map((s) => (
                      <td key={s} className={`px-2 text-right tabular-nums ${p && p.porS[s] !== null ? SEM_TEXT[semaforo(p.porS[s])] : 'text-slate-700'} ${peorS === s && p?.porS[s] != null ? 'font-semibold underline decoration-dotted' : ''}`}>
                        {p ? fmtPct(p.porS[s]) : '—'}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="text-slate-300">
                <td className="py-2 pr-3 font-medium">Promedio mensual</td>
                {meses.map((m) => (
                  <td key={m} className="px-2 text-right"><PctSem pct={promedios[m] ?? null} /></td>
                ))}
                <td className="px-2 text-right text-xs">{previo ? <Delta actual={prom} previo={promedios[previo]} /> : '—'}</td>
                {S_LIST.map((s) => (
                  <td key={s} className="px-2 text-right"><PctSem pct={promS(s)} /></td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      {areaSel && (
        <Section
          title={`De dónde sale: ${areaSel} · ${nombreMes(mes, true)}`}
          subtitle="Los ítems con peor puntaje primero: son los que hay que atacar. 1 = muy mal, 5 = excelente."
          actions={<button onClick={() => setAreaSel(null)} className="text-xs text-slate-400 hover:text-slate-200">cerrar ✕</button>}
        >
          {!detalle ? (
            <p className="text-sm text-slate-500">Este área no tiene auditoría en el mes seleccionado.</p>
          ) : (
            detalle.auditorias.map((a) => {
              const r = calcAuditoria(a);
              const items = ITEMS[a.tipo]
                .map((i) => ({ i, p: a.puntajes[i.id] }))
                .filter((x): x is { i: (typeof ITEMS)['interior'][number]; p: number } => typeof x.p === 'number')
                .sort((x, y) => x.p - y.p);
              return (
                <div key={a.id} className="rounded-lg border border-slate-800 p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <b className="text-slate-200">{a.tipo === 'exterior' ? `Sector ${a.area}` : a.area}</b>
                    <span className="text-slate-500">{fmtFecha(a.fecha)}{a.auditor && ` · ${a.auditor}`}</span>
                    <Chip sem={semaforo(r.pct)}>{fmtPct(r.pct)}</Chip>
                    {r.detalle && <span className="text-xs text-slate-500">{r.evaluados}/{r.total} ítems evaluados</span>}
                  </div>
                  {!r.detalle ? (
                    <p className="text-xs text-slate-500">Se cargó solo el porcentaje (sin detalle por ítem).</p>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {items.map(({ i, p }) => (
                        <li key={i.id} className="flex items-start gap-2 text-xs">
                          <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded font-semibold text-white ${p <= 2 ? 'bg-status-red/80' : p === 3 ? 'bg-status-yellow/80 text-slate-950' : 'bg-status-green/80'}`}>{p}</span>
                          <span className="text-slate-300"><span className="text-slate-500">{NOMBRE_S[i.s].corto} · </span>{i.texto}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </Section>
      )}
    </div>
  );
}
