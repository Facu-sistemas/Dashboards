import { Fragment, useMemo, useState } from 'react';
import { useMesDeUrl } from '@/lib/mes-desde-url';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme, type ChartTheme } from '@/components/shared/useChartTheme';
import { fmtFecha, SGC_UMBRAL_AMARILLO as UMBRAL_AMARILLO, SGC_UMBRAL_VERDE as UMBRAL_VERDE } from './sgc-calc';
import {
  AREAS_4S, calcAuditoria, fmtPct2 as fmtPct, global5s, itemsDe, nombreMes, NOMBRE_S, CLAVES_LINEA, objetivo5s, ponderado, porLinea, semaforo,
  type ItemS5, type NumS, type Objetivos5s, type Seguimiento,
} from './s5-calc';
import { Chip, Kpi, Section, SEM_TEXT } from './sgc-ui';
import { PctSem } from './s5-ui';

const S_3S: NumS[] = [1, 2, 3];
const S_4S: NumS[] = [1, 2, 3, 4];
/** Áreas de la Línea 4S que además tienen su propia card arriba. */
const AREAS_4S_EN_CARDS = [{ area: 'Almacén', titulo: 'Almacén' }, { area: 'Depósito producto terminado', titulo: 'Depósito producto terminado' }];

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

const auditadas = (n: number) => (n === 0 ? 'sin auditorías este mes' : `${n} ${n === 1 ? 'área auditada' : 'áreas auditadas'}`);

/** Todo lo que el resumen necesita de una línea en un mes. */
function datosLinea(seg: Seguimiento, mes: string) {
  const delMes = seg.filas
    .map((f) => ({ f, p: f.meses[mes] }))
    .filter((x) => x.p && x.p.pct !== null)
    .sort((a, b) => b.p!.pct! - a.p!.pct!);
  const prom = seg.promedios[mes] ?? null;
  const promS = (s: NumS) => ponderado(delMes.map((x) => [x.p!.porS[s], x.p!.pesoS[s]]));
  return {
    delMes,
    prom,
    promS,
    rojas: delMes.filter((x) => semaforo(x.p!.pct) === 'rojo'),
    mejor: delMes[0],
    peor: delMes[delMes.length - 1],
  };
}

const tooltipStyle = (theme: ChartTheme) => ({ background: theme.tooltipBg, border: `1px solid ${theme.tooltipBorder}`, color: theme.tooltipText, fontSize: 12 });

/** Gráfico de barras por área + "Por S" + evolución de UNA línea. */
function GraficosLinea({
  titulo, seg, mes, sList, areaSel, setAreaSel, apilado = false, objetivos,
}: {
  titulo: string;
  seg: Seguimiento;
  mes: string;
  sList: NumS[];
  areaSel: string | null;
  setAreaSel: (a: string) => void;
  /** true = el gráfico de barras a todo el ancho y "Por S" + "Evolución" lado a lado debajo (ahorra espacio cuando hay pocas áreas). */
  apilado?: boolean;
  objetivos?: Objetivos5s;
}) {
  const theme = useChartTheme();
  const { delMes, promS } = datosLinea(seg, mes);
  const colorSem = (pct: number | null) => (semaforo(pct) === 'verde' ? theme.secondary : semaforo(pct) === 'amarillo' ? theme.warn : theme.danger);
  const evolucion = seg.meses.map((m) => ({ mes: nombreMes(m), pct: seg.promedios[m] == null ? null : Math.round(seg.promedios[m]! * 100) / 100, obj: objetivo5s(m, CLAVES_LINEA[titulo === 'Línea 4S' ? '4s' : '3s'], objetivos) }));
  const tt = tooltipStyle(theme);

  const barras = (
    <Section
      title={`Cumplimiento por área · ${nombreMes(mes, true)}`}
      subtitle={`Verde desde ${UMBRAL_VERDE}%, amarillo desde ${UMBRAL_AMARILLO}%. Solo las áreas auditadas en el mes. Tocá una barra para ver de dónde sale.`}
    >
      {delMes.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">Sin auditorías de la {titulo} en {nombreMes(mes, true)}.</p>
      ) : (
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
                <Cell key={x.f.area} fill={colorSem(x.p!.pct)} opacity={areaSel && areaSel !== x.f.area ? 0.25 : 1} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </Section>
  );
  const porS = (
    <Section title={`Por S (promedio ${titulo})`} subtitle={`Dónde está el problema: ${sList.length === 4 ? 'selección, orden, limpieza o estandarización' : 'selección, orden o limpieza'}.`}>
      <div className="flex flex-col gap-3">
        {sList.map((s) => (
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
  );
  const evolucionSec = (
    <Section title="Evolución del promedio" subtitle="Un punto por mes cargado; la línea punteada es el objetivo de cada mes.">
      <ResponsiveContainer width="100%" height={150}>
        <LineChart data={evolucion} margin={{ left: -16, right: 12, top: 8 }}>
          <CartesianGrid stroke={theme.grid} />
          <XAxis dataKey="mes" stroke={theme.axis} fontSize={11} />
          <YAxis domain={[0, 100]} stroke={theme.axis} fontSize={11} tickFormatter={(v) => `${v}%`} />
          <Tooltip contentStyle={tt} formatter={(v: number, nombre: string) => [fmtPct(v), nombre === 'obj' ? 'Objetivo' : 'Promedio']} />
          <Line type="stepAfter" dataKey="obj" stroke={theme.secondary} strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="pct" stroke={theme.primary} strokeWidth={2} dot={{ r: 4 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </Section>
  );

  if (apilado)
    return (
      <div className="flex flex-col gap-5">
        {barras}
        <div className="grid gap-5 lg:grid-cols-2">
          {porS}
          {evolucionSec}
        </div>
      </div>
    );
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="lg:col-span-2">{barras}</div>
      <div className="flex flex-col gap-5">
        {porS}
        {evolucionSec}
      </div>
    </div>
  );
}

/** Un renglón por sector del Exterior (se despliega debajo de su fila), para ver de dónde sale el promedio. */
function FilasSectores({ fila, meses, mes, sList }: { fila: Seguimiento['filas'][number]; meses: string[]; mes: string; sList: NumS[] }) {
  const de = (m: string, sector: string) => fila.meses[m]?.auditorias.find((a) => a.area === sector);
  const sectores = [...new Set(meses.flatMap((m) => fila.meses[m]?.auditorias.map((a) => a.area) ?? []))].sort((a, b) => a.localeCompare(b, 'es'));
  return (
    <>
      {sectores.map((sector) => {
        const sel = de(mes, sector);
        const r = sel ? calcAuditoria(sel) : null;
        return (
          <tr key={sector} className="border-b border-slate-800/60 bg-slate-800/30 text-xs">
            <td className="py-1.5 pl-6 pr-3 text-slate-300">
              ↳ {sector}
              {sel && <span className="ml-2 text-slate-500" title="Fecha y auditor de la auditoría que se usa en el mes seleccionado">{fmtFecha(sel.fecha)}{sel.auditor && ` · ${sel.auditor}`}</span>}
            </td>
            {meses.map((m) => {
              const a = de(m, sector);
              if (!a) return <td key={m} className="px-2 text-right text-slate-700">—</td>;
              const propia = a.fecha.startsWith(m);
              const pct = calcAuditoria(a).pct;
              return (
                <td key={m} className="px-2 text-right" title={`Auditoría del ${fmtFecha(a.fecha)}${propia ? '' : ' (sin una nueva en este mes)'}`}>
                  {propia ? <PctSem pct={pct} /> : <span className="tabular-nums text-slate-500">{fmtPct(pct)}</span>}
                </td>
              );
            })}
            <td />
            {sList.map((s) => (
              <td key={s} className={`px-2 text-right tabular-nums ${r && r.porS[s] !== null ? SEM_TEXT[semaforo(r.porS[s])] : 'text-slate-700'}`}>
                {r ? fmtPct(r.porS[s]) : '—'}
              </td>
            ))}
          </tr>
        );
      })}
    </>
  );
}

/** Tabla "Seguimiento por áreas" de UNA línea (la 4S suma la columna 4S). */
function TablaLinea({
  titulo, seg, mes, previo, sList, areaSel, setAreaSel,
}: {
  titulo: string;
  seg: Seguimiento;
  mes: string;
  previo: string | undefined;
  sList: NumS[];
  areaSel: string | null;
  setAreaSel: (a: string) => void;
}) {
  const { prom, promS } = datosLinea(seg, mes);
  const { meses, filas, promedios } = seg;
  const [verSectores, setVerSectores] = useState(false);
  return (
    <Section
      title={`Seguimiento por áreas · ${titulo}`}
      subtitle={`Se arma sola con las auditorías cargadas. ${sList.map((s) => NOMBRE_S[s].corto).join('/')} son del mes seleccionado; subrayado, lo más flojo de cada área.`}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-medium" title="Área de planta auditada (el Exterior es el promedio de sus sectores)">Área</th>
              {meses.map((m) => (
                <th key={m} className="px-2 text-right font-medium" title={`% de cumplimiento en ${nombreMes(m, true)}: solo auditorías de ese mes; «—» = sin auditar.`}>{nombreMes(m)}</th>
              ))}
              <th className="px-2 text-right font-medium" title="Cambio contra el mes anterior">Variación</th>
              {sList.map((s) => (
                <th key={s} className="px-2 text-right font-medium" title={NOMBRE_S[s].hint}>{NOMBRE_S[s].corto}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...filas].sort((a, b) => (a.meses[mes]?.pct ?? 101) - (b.meses[mes]?.pct ?? 101)).map((f) => {
              const p = f.meses[mes];
              const peorS = p ? sList.reduce((m, s) => ((p.porS[s] ?? 101) < (p.porS[m] ?? 101) ? s : m), 1 as NumS) : null;
              return (
                <Fragment key={f.area}>
                <tr onClick={() => { setAreaSel(f.area); if (f.tipo === 'exterior') setVerSectores((v) => !v); }} className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40 ${areaSel === f.area ? 'bg-slate-800/60' : ''}`}>
                  <td className="py-2 pr-3 text-slate-200">
                    {f.area}
                    {f.tipo === 'exterior' && (
                      <span className="ml-2 text-xs text-slate-500" title="Tocá la fila para ver cada sector que entra en el promedio">{verSectores ? '▾' : '▸'} {p?.auditorias.length ?? 0} sectores</span>
                    )}
                  </td>
                  {meses.map((m) => (
                    <td key={m} className="px-2 text-right">
                      {!f.meses[m] ? (
                        <span className="text-slate-700" title={`Sin auditoría en ${nombreMes(m, true)}`}>—</span>
                      ) : (
                        <PctSem pct={f.meses[m]!.pct} />
                      )}
                    </td>
                  ))}
                  <td className="px-2 text-right text-xs">{!p ? (
                      <span className="text-slate-500" title="Todavía no se auditó este mes">sin auditar</span>
                    ) : previo ? (
                      <Delta actual={p.pct} previo={f.meses[previo]?.pct} />
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}</td>
                  {sList.map((s) => (
                    <td key={s} className={`px-2 text-right tabular-nums ${p && p.porS[s] !== null ? SEM_TEXT[semaforo(p.porS[s])] : 'text-slate-700'} ${peorS === s && p?.porS[s] != null ? 'font-semibold underline decoration-dotted' : ''}`}>
                      {p ? fmtPct(p.porS[s]) : '—'}
                    </td>
                  ))}
                </tr>
                {f.tipo === 'exterior' && verSectores && <FilasSectores fila={f} meses={meses} mes={mes} sList={sList} />}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="text-slate-300">
              <td className="py-2 pr-3 font-medium" title="Ponderado por puntos: puntos obtenidos sobre puntos posibles de todas las áreas">Promedio ponderado</td>
              {meses.map((m) => (
                <td key={m} className="px-2 text-right"><PctSem pct={promedios[m] ?? null} /></td>
              ))}
              <td className="px-2 text-right text-xs">{previo ? <Delta actual={prom} previo={promedios[previo]} /> : '—'}</td>
              {sList.map((s) => (
                <td key={s} className="px-2 text-right"><PctSem pct={promS(s)} /></td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Section>
  );
}

export default function S5Resumen({ seguimiento, onCargar, objetivos }: { seguimiento: Seguimiento; onCargar: () => void; objetivos?: Objetivos5s }) {
  const { meses, filas } = seguimiento;
  const [mesSel, setMesSel] = useState<string | null>(null);
  useMesDeUrl(setMesSel);
  // Desde el Tablero central llega con el área de la tarjeta ya elegida.
  const [areaSel, setAreaSel] = useState<string | null>(() => new URLSearchParams(location.search).get('area'));
  const mes = (mesSel && meses.includes(mesSel) ? mesSel : meses[meses.length - 1]) ?? '';
  const previo = meses[meses.indexOf(mes) - 1];

  const seg3 = useMemo(() => porLinea(seguimiento, '3s'), [seguimiento]);
  const seg4 = useMemo(() => porLinea(seguimiento, '4s'), [seguimiento]);
  const d3 = datosLinea(seg3, mes);
  const d4 = datosLinea(seg4, mes);
  const prev3 = previo ? (seg3.promedios[previo] ?? null) : null;
  const prev4 = previo ? (seg4.promedios[previo] ?? null) : null;
  const global = global5s(seguimiento, mes, objetivos);
  const globalPrevio = previo ? global5s(seguimiento, previo, objetivos) : null;
  // La variación solo se muestra si los dos meses miden las mismas partes.
  const globalComparable = globalPrevio !== null && globalPrevio.incluidas.join() === global.incluidas.join();
  const detalle = areaSel ? filas.find((f) => f.area === areaSel)?.meses[mes] : undefined;

  if (!meses.length)
    return (
      <Section title="Todavía no hay auditorías">
        <p className="text-sm text-slate-400">
          Cargá la primera en la pestaña <button onClick={onCargar} className="text-brand-400 underline">Auditorías</button> y el seguimiento se arma solo.
        </p>
      </Section>
    );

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
        <span className="ml-auto text-xs text-slate-500">Cada mes cuenta solo lo auditado en ese mes</span>
      </div>

      {/* Todos los títulos arrancan a la misma altura y reservan dos renglones: el largo crece hacia abajo y los números quedan alineados. */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7 [&>*>p:first-child]:min-h-8 [&>*>p:first-child]:items-start [&>*>p:first-child>span]:mt-1">
        <Kpi
          label="Global 5S"
          value={fmtPct(global.pct)}
          sem={semaforo(global.pct)}
          hint={`Promedio de Línea 3S, Almacén y Depósito producto terminado, un tercio cada una. El objetivo es el mismo promedio de sus objetivos. Lo que no se auditó en el mes no entra ni en el % ni en el objetivo.${global.faltan.length ? ` Sin auditar: ${global.faltan.join(', ')}.` : ''}`}
          sub={<>Objetivo {fmtPct(global.objetivo)} · {global.incluidas.length} de 3 auditadas{globalComparable && previo && global.pct !== null && globalPrevio.pct !== null && <> · vs {nombreMes(previo)}: <Delta actual={global.pct} previo={globalPrevio.pct} /></>}</>}
        />
        <Kpi
          label="Línea 3S"
          value={fmtPct(d3.prom)}
          sem={semaforo(d3.prom)}
          hint={`Ponderado por puntos: puntos obtenidos sobre puntos posibles de las áreas auditadas en el mes, sin las de la Línea 4S (${AREAS_4S.join(', ')}). Un área con más preguntas puntuadas pesa más. Se evalúa en 1S, 2S y 3S.`}
          sub={<>{auditadas(d3.delMes.length)}{previo && d3.prom !== null && prev3 !== null && <> · vs {nombreMes(previo)}: <Delta actual={d3.prom} previo={prev3} /></>}</>}
        />
        <Kpi
          label="Línea 4S"
          value={fmtPct(d4.prom)}
          sem={semaforo(d4.prom)}
          hint={`Ponderado por puntos (obtenidos sobre posibles) de ${AREAS_4S.join(', ')}. Estas áreas se evalúan en 1S, 2S, 3S y además 4S (Estandarización), y no cuentan en la Línea 3S.`}
          sub={<>{auditadas(d4.delMes.length)}{previo && d4.prom !== null && prev4 !== null && <> · vs {nombreMes(previo)}: <Delta actual={d4.prom} previo={prev4} /></>}</>}
        />
        {AREAS_4S_EN_CARDS.map(({ area, titulo }) => {
          const p = d4.delMes.find((x) => x.f.area === area);
          const antes = previo ? p?.f.meses[previo]?.pct : undefined;
          return (
            <Kpi
              key={area}
              label={titulo}
              value={fmtPct(p?.p!.pct ?? null)}
              sem={semaforo(p?.p!.pct ?? null)}
              hint={`% de la auditoría de ${area} en el mes elegido (1S a 4S). Es una de las áreas que arman la Línea 4S.`}
              sub={!p ? 'sin auditar este mes' : antes != null ? <>vs {nombreMes(previo!)}: <Delta actual={p.p!.pct} previo={antes} /></> : 'auditada este mes'}
            />
          );
        })}
        <Kpi label="Mejor área" value={fmtPct(d3.mejor?.p!.pct ?? null)} sem={semaforo(d3.mejor?.p!.pct ?? null)} hint="El área de la Línea 3S con mayor % del mes." sub={d3.mejor?.f.area} />
        <Kpi label="Peor área" value={fmtPct(d3.peor?.p!.pct ?? null)} sem={semaforo(d3.peor?.p!.pct ?? null)} hint="El área de la Línea 3S con menor % del mes: la primera para atacar." sub={d3.peor?.f.area} />
      </div>

      <p className="-mt-2 text-xs text-slate-500">
        <b className="text-slate-400">Cómo se calcula:</b> los promedios son ponderados por puntos (puntos obtenidos ÷ puntos posibles de todas las áreas), así que un área con más preguntas puntuadas pesa más. El Exterior suma los puntos de todos sus sectores.
      </p>

      <h3 className="-mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">Línea 3S</h3>
      <GraficosLinea titulo="Línea 3S" seg={seg3} mes={mes} sList={S_3S} areaSel={areaSel} setAreaSel={setAreaSel} objetivos={objetivos} />
      <TablaLinea titulo="Línea 3S" seg={seg3} mes={mes} previo={previo} sList={S_3S} areaSel={areaSel} setAreaSel={setAreaSel} />

      <h3 className="-mb-2 mt-2 text-sm font-semibold uppercase tracking-wide text-slate-400">Línea 4S</h3>
      <p className="-mb-2 text-xs text-slate-500">{AREAS_4S.join(' · ')} — se evalúan también en 4S (Estandarización) y no entran en el promedio de la Línea 3S.</p>
      <GraficosLinea titulo="Línea 4S" seg={seg4} mes={mes} sList={S_4S} areaSel={areaSel} setAreaSel={setAreaSel} apilado objetivos={objetivos} />
      <TablaLinea titulo="Línea 4S" seg={seg4} mes={mes} previo={previo} sList={S_4S} areaSel={areaSel} setAreaSel={setAreaSel} />

      {areaSel && (
        <Section
          title={`De dónde sale: ${areaSel} · ${nombreMes(mes, true)}`}
          subtitle="Los ítems con peor puntaje primero: son los que hay que atacar. 1 = muy mal, 5 = excelente."
          actions={<button onClick={() => setAreaSel(null)} className="text-xs text-slate-400 hover:text-slate-200">cerrar ✕</button>}
        >
          {!detalle ? (
            <p className="text-sm text-slate-500">Este área todavía no tenía auditorías en el mes seleccionado.</p>
          ) : (
            detalle.auditorias.map((a) => {
              const r = calcAuditoria(a);
              const items = itemsDe(a.tipo, a.area)
                .map((i) => ({ i, p: a.puntajes[i.id] }))
                .filter((x): x is { i: ItemS5; p: number } => typeof x.p === 'number')
                .sort((x, y) => x.p - y.p);
              return (
                <div key={a.id} className="rounded-lg border border-slate-800 p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <b className="text-slate-200">{a.tipo === 'exterior' ? `Sector ${a.area}` : a.area}</b>
                    <span className="text-slate-500">{fmtFecha(a.fecha)}{a.auditor && ` · ${a.auditor}`}</span>
                    <Chip sem={semaforo(r.pct)}>{fmtPct(r.pct)}</Chip>
                    {r.reprobada && <Chip sem="rojo" title="Los dos criterios críticos de Selección (máquinas y equipos; objetos y basura en pisos y pasillos) puntuaron 1: puede provocar accidentes">Reprobada</Chip>}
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
