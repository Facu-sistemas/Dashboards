import { Fragment } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { aniosDisponibles, idxsForPeriodo, TRIMESTRES } from '@/components/gerencia/PeriodPicker';
import {
  acumular, distribucion, FAMILIAS_ENTREGA, META_EN_PLAZO, pctEnPlazo, percentil, plazoDias, promedioDias, RANGOS, semaforoEntrega,
  type Acumulado, type FilaEntrega, type MesEntrega,
} from '@/lib/pedido-remito';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const dias = (v: number | null) => (v === null ? '—' : n1.format(v));
const pct = (v: number | null) => (v === null ? '—' : `${n0.format(Math.floor(v))} %`);
const COLOR = { verde: 'rgb(var(--status-green))', amarillo: 'rgb(var(--status-yellow))', rojo: 'rgb(var(--status-red))', 'sin-dato': 'rgb(var(--slate-500) / 0.35)' };
const color = (a: Acumulado) => COLOR[semaforoEntrega(pctEnPlazo(a))];
const caja = 'rounded-lg border border-slate-800 bg-slate-900 p-5';
const th = 'px-2 py-2 text-right font-semibold first:text-left';
const td = 'px-2 py-1.5 text-right tabular-nums first:text-left';

interface Props {
  year: number;
  onYearChange: (y: number) => void;
  periodo: string;
  onPeriodoChange: (p: string) => void;
  nMeses: number;
}

/** Barras de los 12 meses: el número grande son los días promedio; el color, el % en plazo contra la meta. */
function Barras({ meses, filtro, max, nMeses, periodo, onPeriodo }: { meses: MesEntrega[]; filtro?: (f: FilaEntrega) => boolean; max: number; nMeses: number; periodo: string; onPeriodo: (p: string) => void }) {
  return (
    <div className="flex w-full items-end gap-1 overflow-x-auto">
      {MESES.map((nombre, i) => {
        const a = acumular(meses.slice(i, i + 1), filtro);
        const v = promedioDias(a);
        const texto = `${nombre}: ${v === null ? 'sin dato' : `${dias(v)} días promedio, ${pct(pctEnPlazo(a))} en plazo, ${n0.format(a.u)} unidades`}`;
        return (
          <button key={nombre} type="button" disabled={i >= nMeses} onClick={() => onPeriodo(`M${i}`)} title={texto} aria-label={texto} className={`flex min-w-[2.75rem] flex-1 flex-col items-center justify-end gap-1 rounded-md px-0.5 pb-1 pt-0.5 ${periodo === `M${i}` ? 'bg-slate-800' : 'enabled:hover:bg-slate-800/60'}`}>
            <span className="text-[11px] font-bold tabular-nums text-slate-200">{dias(v)}</span>
            <i className="block w-full rounded-sm" style={{ height: v === null ? 6 : Math.max(2, (v / max) * 78), background: color(a) }} />
            <span className="text-[10px] tabular-nums text-slate-400">{pct(pctEnPlazo(a))}</span>
            <span className="text-[10px] font-bold text-slate-500">{nombre.slice(0, 3)}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function PedidoRemitoSection({ year, onYearChange, periodo, onPeriodoChange, nMeses }: Props) {
  const { data: aniosOdoo } = useApiQuery<number[]>(['anios-objetivos'], '/api/anios-objetivos');
  const q = useApiQuery<{ year: number; meses: MesEntrega[] }>(['logistica-pedido-remito', year], `/api/logistica-pedido-remito?year=${year}`, { guardado: true });
  const anios = [...new Set([...aniosDisponibles(), ...(aniosOdoo ?? []), year])].sort((a, b) => a - b);
  const meses = q.data?.meses ?? [];
  const idxs = idxsForPeriodo(periodo, nMeses);
  const delPeriodo = meses.filter((_, i) => idxs.includes(i));
  const total = acumular(delPeriodo);
  const esMes = periodo.startsWith('M');
  const tri = TRIMESTRES.findIndex(([k]) => k === periodo);
  const mesSel = idxs.length ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  const mesPlazo = `${year}-${String(mesSel + 1).padStart(2, '0')}`;
  const nombre = esMes ? `${MESES[mesSel]} ${year}` : tri >= 0 ? `Q${tri + 1} ${year}` : `Acumulado ${year}`;
  const max = Math.max(1, ...meses.map((m) => promedioDias(acumular([m])) ?? 0));
  const porFamilia = FAMILIAS_ENTREGA.map(([k, n]) => ({ k, n, a: acumular(delPeriodo, (f) => f.familia === k), plazo: plazoDias(k, mesPlazo) }));
  const grados = (pctEnPlazo(total) ?? 0) * 3.6;
  const boton = (activo: boolean) => `px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300'}`;

  const politicas: [string, (f: FilaEntrega) => boolean][] = [['Kanban', (f) => f.kanban], ['No Kanban', (f) => !f.kanban], ['Ponderado', () => true]];
  const celdas = (filtro: (f: FilaEntrega) => boolean) =>
    politicas.map(([n, p]) => {
      const a = acumular(delPeriodo, (f) => filtro(f) && p(f));
      return (
        <td key={n} className={td}>
          {dias(promedioDias(a))} <span className="text-xs text-slate-500">{a.u > 0 ? n0.format(a.u) : ''}</span>
        </td>
      );
    });

  const dispersion = FAMILIAS_ENTREGA.flatMap(([k, n]) =>
    ([['Kanban', true], ['No Kanban', false]] as const).map(([pn, kb]) => ({ nombre: `${n} ${pn}`, a: acumular(delPeriodo, (f) => f.familia === k && f.kanban === kb) }))
  ).filter((d) => d.a.u >= 15);

  const ids = new Map(delPeriodo.flatMap((m) => m.filas).filter((f) => f.familia === 'sillones').map((f) => [f.id, f.nombre]));
  const lentos = [...ids]
    .map(([id, n]) => ({ id, n, a: acumular(delPeriodo, (f) => f.id === id) }))
    .filter((p) => p.a.u >= 15)
    .sort((a, b) => promedioDias(b.a)! - promedioDias(a.a)!)
    .slice(0, 6);

  return (
    <section className="flex flex-col gap-4">
      <header className="rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Tiempo de entrega · {nombre}</div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select aria-label="Año" value={year} onChange={(e) => onYearChange(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
              {anios.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <select aria-label="Mes" value={mesSel} onChange={(e) => onPeriodoChange(`M${e.target.value}`)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
              {MESES.map((m, i) => <option key={m} value={i} disabled={i >= nMeses}>{m}</option>)}
            </select>
            <span className="inline-flex overflow-hidden rounded border border-slate-700">
              <button type="button" className={boton(esMes)} onClick={() => onPeriodoChange(`M${mesSel}`)}>Mes</button>
              {TRIMESTRES.map(([k, ix], n) => <button key={k} type="button" disabled={ix[0]! >= nMeses} className={boton(periodo === k)} onClick={() => onPeriodoChange(k)}>Q{n + 1}</button>)}
              <button type="button" className={boton(periodo === 'ACU')} onClick={() => onPeriodoChange('ACU')}>Acumulado</button>
            </span>
          </div>
        </div>
        <p className="mb-2 mt-3 text-center text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Días ponderados de pedido a remito · {year}</p>
        <Barras meses={meses} max={max} nMeses={nMeses} periodo={periodo} onPeriodo={onPeriodoChange} />
        <p className="mt-1 text-center text-[10px] text-slate-500">Meta: {META_EN_PLAZO} % de las unidades en plazo · verde 100 % o más de la meta · amarillo 90 a 99 % · rojo menos de 90 % · arriba de la barra, días promedio; abajo, % en plazo</p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-6">
          <span className="relative inline-flex h-[124px] w-[124px] rounded-full" style={{ background: `conic-gradient(${color(total)} 0deg ${grados}deg, rgb(var(--slate-500) / 0.3) ${grados}deg 360deg)` }}>
            <span className="absolute inset-[11px] flex flex-col items-center justify-center rounded-full bg-slate-950">
              <b className="text-2xl tabular-nums text-slate-100">{dias(promedioDias(total))}</b>
              <span className="text-[11px] text-slate-400">días · {pct(pctEnPlazo(total))}</span>
            </span>
          </span>
          <ul className="space-y-1 text-sm">
            {porFamilia.map((f) => (
              <li key={f.k} className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 rounded-full" style={{ background: color(f.a) }} />
                <span className="w-20 text-slate-400">{f.n}</span>
                <b className="tabular-nums text-slate-100">{dias(promedioDias(f.a))} días</b>
                <span className="text-xs text-slate-500">{pct(pctEnPlazo(f.a))} en {f.plazo} días</span>
              </li>
            ))}
          </ul>
        </div>
      </header>

      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}{q.data && ' Lo que se ve abajo es lo último guardado.'}</p>}
      {q.isFetching && q.data && <p className="text-xs text-slate-500">Actualizando con Odoo…</p>}
      {q.isLoading && !q.data && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}

      {q.data && (
        <>
          <div className="grid grid-cols-3 gap-3">
            {politicas.map(([n, p]) => {
              const a = acumular(delPeriodo, p);
              return (
                <div key={n} className={caja}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{n}</p>
                  <p className="mt-2 text-3xl font-semibold text-slate-100">{dias(promedioDias(a))} días</p>
                  <p className="mt-1 text-xs text-slate-400">{n0.format(a.u)} unidades · {pct(pctEnPlazo(a))} en plazo</p>
                </div>
              );
            })}
          </div>

          <div className={`${caja} overflow-x-auto`}>
            <h4 className="mb-3 text-sm font-semibold text-slate-100">Por categoría · {nombre} <span className="font-normal text-slate-500">días · unidades</span></h4>
            <table className="w-full text-sm text-slate-200">
              <thead className="text-xs uppercase tracking-wide text-slate-400">
                <tr>{['Categoría', 'Kanban', 'No Kanban', 'Ponderado'].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {(['colchones', 'sillones', 'reventa'] as const).map((k) => {
                  const subs = [...new Set(delPeriodo.flatMap((m) => m.filas).filter((f) => f.familia === k).map((f) => f.sub))].sort();
                  return (
                    <Fragment key={k}>
                      <tr className="border-t border-slate-700 font-semibold">
                        <td className={td}>{FAMILIAS_ENTREGA.find(([x]) => x === k)![1]}</td>
                        {celdas((f) => f.familia === k)}
                      </tr>
                      {subs.map((s) => (
                        <tr key={s} className="border-t border-slate-800">
                          <td className={`${td} !pl-6 text-slate-400`}>{s}</td>
                          {celdas((f) => f.familia === k && f.sub === s)}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={caja}>
            <h4 className="text-sm font-semibold text-slate-100">Cómo se forma el promedio · {nombre}</h4>
            <p className="mb-3 text-xs text-slate-400">% de unidades por rango de días ({RANGOS.map(([n]) => n).join(' · ')}). Grupos con 15 unidades o más.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-slate-200">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr>{['Grupo', ...RANGOS.map(([n]) => n), 'La mitad en', '9 de 10 en', 'Peor caso'].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {dispersion.map((d) => (
                    <tr key={d.nombre} className="border-t border-slate-800">
                      <td className={td}>{d.nombre}</td>
                      {distribucion(d.a).map((v, i) => <td key={i} className={td} style={{ background: `rgb(var(--status-${i < 2 ? 'green' : i < 4 ? 'yellow' : 'red'}) / ${(v / 160).toFixed(2)})` }}>{n0.format(v)}</td>)}
                      <td className={td}>{percentil(d.a, 0.5)}</td>
                      <td className={`${td} font-semibold`}>{percentil(d.a, 0.9)}</td>
                      <td className={td}>{percentil(d.a, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {lentos.length > 0 && (
              <div className="mt-5 overflow-x-auto">
                <h5 className="mb-2 text-sm font-semibold text-slate-100">Sillones que más tardan <span className="font-normal text-slate-500">con 15 unidades o más</span></h5>
                <table className="w-full text-sm text-slate-200">
                  <thead className="text-xs uppercase tracking-wide text-slate-400">
                    <tr>{['Producto', 'Unidades', 'Promedio', 'Mín.', 'Máx.'].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {lentos.map((p) => (
                      <tr key={p.id} className="border-t border-slate-800">
                        <td className={td}>{p.n}</td>
                        <td className={td}>{n0.format(p.a.u)}</td>
                        <td className={td}>{dias(promedioDias(p.a))}</td>
                        <td className={td}>{percentil(p.a, 0)}</td>
                        <td className={td}>{percentil(p.a, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className={caja}>
            <h4 className="text-sm font-semibold text-slate-100">Evolutivo por categoría · {year}</h4>
            <p className="mb-2 text-xs text-slate-400">
              Arriba de cada barra, días promedio; abajo, % en plazo (define el color). Plazo {year < 2027 ? 'de referencia' : 'vigente por trimestre'}:{' '}
              {FAMILIAS_ENTREGA.map(([k, n]) => `${n.toLowerCase()} ${year === 2027 ? [1, 4, 7, 10].map((m) => plazoDias(k, `2027-${String(m).padStart(2, '0')}`)).join('/') : plazoDias(k, `${year}-01`)} días`).join(' · ')}.
            </p>
            {FAMILIAS_ENTREGA.map(([k, n]) => (
              <div key={k} className="mt-4">
                <h5 className="mb-1 text-sm font-semibold text-slate-100">{n}</h5>
                <Barras meses={meses} filtro={(f) => f.familia === k} max={Math.max(1, ...meses.map((m) => promedioDias(acumular([m], (f) => f.familia === k)) ?? 0))} nMeses={nMeses} periodo={periodo} onPeriodo={onPeriodoChange} />
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
