import { Fragment, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { aniosDisponibles, idxsForPeriodo, periodoActual, TRIMESTRES } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { FilaSinPedido } from '@/lib/stock-sin-pedido';
import { ANIO_OBJETIVO, BASE_SIN_PEDIDO, objetivoSinPedido } from '@/lib/stock-sin-pedido-objetivo';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { ETIQUETA, desvio, estadoDe } from '@/lib/tablero-central/semaforo';
import { COL, SOFT } from '@/components/tablero-central/estilos';

interface Resp {
  year: number;
  meses: { mes: string; corte: string; productos: FilaSinPedido[] }[];
}

const TASA_ANUAL = 29; // la misma de Rotación de stock (planilla de rentabilidad de Finanzas)
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const GRUPOS: { nombre: string; color: string; categoria?: string }[] = [
  { nombre: 'Mesas y sillas', color: '#3987e5', categoria: 'Reventa / Mesas' },
  { nombre: 'Colchones espuma', color: '#199e70', categoria: 'Colchones / Espuma' },
  { nombre: 'Sofás Lean', color: '#d95926', categoria: 'Sillon / Lean' },
  { nombre: 'Sillones de reventa', color: '#c98500', categoria: 'Reventa / Sillones' },
  { nombre: 'Colchones resorte', color: '#9085e9', categoria: 'Colchones / Resorte' },
  { nombre: 'Resto de categorías', color: '#6b7280' },
];
const grupoDe = (categoria: string) => {
  const i = GRUPOS.findIndex((g) => g.categoria === categoria);
  return i >= 0 ? i : GRUPOS.length - 1;
};
const FAMILIAS: [string, string][] = [['Reventa', 'Reventa'], ['Sillones', 'Sillon'], ['Colchones', 'Colchones']];

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const pesos = (v: number) => `$${n0.format(v)}`;
const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
const parte = (a: number, b: number) => `${n1.format(b ? (a / b) * 100 : 0)}%`;

type Medida = 'valor' | 'unidades';
const sumar = (filas: FilaSinPedido[], medida: Medida) => filas.reduce((a, f) => a + f[medida], 0);

/** Variación contra el período base: bajar es bueno (verde), subir es malo (rojo). */
function Variacion({ actual, base }: { actual: number; base: number | null }) {
  if (base === null || base === 0) return <span className="text-slate-500">—</span>;
  if (actual === base) return <span className="text-slate-500">=</span>;
  const baja = actual < base;
  return (
    <span className="whitespace-nowrap tabular-nums" style={{ color: `rgb(var(--status-${baja ? 'green' : 'red'}))` }}>
      {baja ? '▼' : '▲'} {n1.format(Math.abs(actual / base - 1) * 100)}%
    </span>
  );
}

const IND = INDICADORES.find((i) => i.id === 'stock-sin-pedido')!;

/** Semáforo y desvío contra el objetivo del mes. Con objetivo $0 no hay %: se muestra lo que falta. */
function contraObjetivo(valor: number, mes: string) {
  const objetivo = objetivoSinPedido(mes);
  const estado = estadoDe(IND, valor, objetivo);
  return { objetivo, estado, color: COL[estado], texto: objetivo ? desvio(valor, objetivo) : valor > 0 ? `+${pesosM(valor)}` : '0%' };
}
const claveMes = (anio: number, i: number) => `${anio}-${String(i + 1).padStart(2, '0')}`;

const card = 'rounded-lg border border-slate-800 bg-slate-900 p-4';
const rotulo = 'text-xs font-semibold uppercase tracking-wide text-slate-400';

function Inner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  const [medida, setMedida] = useState<Medida>('valor');
  const [abiertas, setAbiertas] = useState<string[]>([]);
  usePeriodoGerenciaDeUrl(setYear, setPer);

  const q = useApiQuery<Resp>(['stock-sin-pedido', year], `/api/stock-sin-pedido?year=${year}`, { guardado: true });
  const anios = [...new Set([...aniosDisponibles(), year])].sort((a, b) => a - b);
  const meses = q.data?.meses ?? [];
  const nMeses = year < thisYear ? 12 : year === thisYear ? new Date().getMonth() + 1 : 0;
  const idxs = idxsForPeriodo(per, nMeses);
  // Es una foto de stock: en trimestre y acumulado se muestra el último mes.
  const m = idxs.length ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  // Contra qué se compara: el mes anterior; en trimestre, el cierre del trimestre anterior; en acumulado, enero.
  const b = per === 'ACU' ? 0 : per.startsWith('M') ? m - 1 : (idxs[0] ?? 0) - 1;
  const iBase = b >= 0 ? b : per === 'M0' ? null : 0;

  const actual = meses[m]?.productos ?? [];
  const base = iBase === null ? null : (meses[iBase]?.productos ?? null);
  const deBase = (filtro: (f: FilaSinPedido) => boolean, med: Medida) => (base ? sumar(base.filter(filtro), med) : null);
  const valor = sumar(actual, 'valor');
  const total = sumar(actual, medida);
  const fmt = (v: number) => (medida === 'valor' ? pesosM(v) : `${n0.format(v)} u`);
  const grupos = GRUPOS.map((g, i) => ({ ...g, total: sumar(actual.filter((f) => grupoDe(f.categoria) === i), medida), base: deBase((f) => grupoDe(f.categoria) === i, medida) }));
  let grados = 0;
  const torta = grupos
    .map((g) => {
      const desde = grados;
      grados += total ? (g.total / total) * 360 : 0;
      return `${g.color} ${desde}deg ${grados}deg`;
    })
    .join(', ');
  const categorias = Array.from(new Set(actual.map((f) => f.categoria)))
    .map((c) => ({ c, filas: actual.filter((f) => f.categoria === c) }))
    .sort((x, y) => sumar(y.filas, 'valor') - sumar(x.filas, 'valor'));
  const porMes = MESES.map((_, i) => (meses[i] ? sumar(meses[i]!.productos, 'valor') : null));
  const maximo = Math.max(1, ...porMes.map((v) => v ?? 0));
  const meta = contraObjetivo(valor, claveMes(year, m));
  const enPeriodo = (i: number) => (per === 'ACU' ? i < nMeses : idxs.includes(i));
  const boton = (activo: boolean) => `px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`;
  const alternar = (c: string) => setAbiertas((a) => (a.includes(c) ? a.filter((x) => x !== c) : [...a, c]));

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <select aria-label="Año" value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100">
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <span role="group" aria-label="Tipo de período" className="inline-flex overflow-hidden rounded border border-slate-700">
            <button type="button" aria-pressed={per.startsWith('M')} disabled={!nMeses} className={boton(per.startsWith('M'))} onClick={() => setPer(`M${m}`)}>
              Mes
            </button>
            {TRIMESTRES.map(([k, ids], n) => (
              <button key={k} type="button" aria-pressed={per === k} disabled={ids[0]! >= nMeses} className={boton(per === k)} onClick={() => setPer(k)}>
                Q{n + 1}
              </button>
            ))}
            <button type="button" aria-pressed={per === 'ACU'} disabled={!nMeses} className={boton(per === 'ACU')} onClick={() => setPer('ACU')}>
              Acumulado
            </button>
          </span>
          <span className="ml-auto">
            <LastUpdated dataUpdatedAt={q.dataUpdatedAt} actualizando={q.isFetching} />
          </span>
        </div>

        <div className="flex gap-1 overflow-x-auto">
          {MESES.map((nombre, i) => {
            const v = porMes[i] ?? null;
            return (
              <button
                key={nombre}
                type="button"
                disabled={i >= nMeses}
                onClick={() => setPer(`M${i}`)}
                className={`flex h-36 min-w-[3.5rem] flex-1 flex-col items-center justify-end gap-1 rounded-md border pb-1 text-[10px] font-bold disabled:opacity-40 ${enPeriodo(i) ? 'border-slate-400 bg-slate-800' : 'border-transparent enabled:hover:bg-slate-800/60'}`}
              >
                <span className="tabular-nums text-slate-300">{v === null ? '—' : n0.format(v / 1_000_000)}</span>
                <i className="block w-3/5 rounded-t" style={{ height: v === null ? 4 : (v / maximo) * 72, background: '#3987e5' }} />
                <span className="text-slate-500">{nombre}</span>
                {v === null || i === 0 ? <span>&nbsp;</span> : <Variacion actual={v} base={porMes[i - 1] ?? null} />}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-500">
          Millones de pesos a costo, al cierre de cada mes. Verde bajó, rojo subió contra el mes anterior. Los meses cerrados descuentan los pedidos pendientes de hoy, así que son aproximados.
        </p>
      </div>

      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}{q.data && ' Lo que se ve abajo es lo último guardado.'}</p>}
      {q.isLoading && !q.data && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}
      {q.data && !meses[m] && <p className={`${card} text-sm text-slate-400`}>Todavía no hay datos para {year}.</p>}

      {(year === ANIO_OBJETIVO || thisYear < ANIO_OBJETIVO) && (
        <div className={card}>
          <h4 className="text-sm font-semibold text-slate-100">Camino a cero {ANIO_OBJETIVO}</h4>
          <p className="mb-3 text-xs text-slate-400">
            Desde {pesosM(BASE_SIN_PEDIDO)} al cierre de {ANIO_OBJETIVO - 1}, baja {pesosM(BASE_SIN_PEDIDO / 12)} por mes. Millones de pesos. Verde: en objetivo o por debajo; amarillo: hasta 10% arriba; rojo: más de 10%.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead className="text-slate-400">
                <tr>
                  <th />
                  {MESES.map((nombre) => (
                    <th key={nombre} className="px-2 py-1 text-right">
                      {nombre}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-slate-200">
                {['Objetivo', 'Real', 'Desvío'].map((fila) => (
                  <tr key={fila} className="border-t border-slate-800">
                    <td className="py-1.5 pr-2 text-slate-400">{fila}</td>
                    {MESES.map((nombre, i) => {
                      const real = year === ANIO_OBJETIVO && meses[i] ? sumar(meses[i]!.productos, 'valor') : null;
                      const c = real === null ? null : contraObjetivo(real, claveMes(ANIO_OBJETIVO, i));
                      return (
                        <td key={nombre} className="whitespace-nowrap px-2 py-1.5 text-right">
                          {fila === 'Objetivo' ? (
                            n1.format(objetivoSinPedido(claveMes(ANIO_OBJETIVO, i)) / 1_000_000)
                          ) : !c ? (
                            <span className="text-slate-600">—</span>
                          ) : fila === 'Real' ? (
                            n1.format(real! / 1_000_000)
                          ) : (
                            <span className="rounded-full px-2 py-0.5 font-bold" style={{ color: c.color, background: SOFT[c.estado] }}>
                              {c.texto}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {meses[m] && (
        <>
          <div className={card}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-semibold text-slate-100">
                Por categoría · cierre {MESES[m]} {year}
                {iBase !== null && `, contra ${MESES[iBase]}`}
              </h4>
              <span className="inline-flex overflow-hidden rounded border border-slate-700">
                <button type="button" className={boton(medida === 'valor')} onClick={() => setMedida('valor')}>
                  $
                </button>
                <button type="button" className={boton(medida === 'unidades')} onClick={() => setMedida('unidades')}>
                  Unidades
                </button>
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-8">
              <div className="relative h-56 w-56 shrink-0 rounded-full" style={{ background: total ? `conic-gradient(${torta})` : 'rgb(var(--slate-500) / 0.3)' }}>
                <div className="absolute inset-10 flex flex-col items-center justify-center rounded-full bg-slate-900">
                  <b className="text-xl tabular-nums text-slate-100">{fmt(total)}</b>
                  <span className="text-[11px] text-slate-500">sin pedido</span>
                </div>
              </div>
              <table className="text-sm">
                <tbody>
                  {grupos.map((g) => (
                    <tr key={g.nombre}>
                      <td className="py-1 pr-3 text-slate-200">
                        <i className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: g.color }} />
                        {g.nombre}
                      </td>
                      <td className="px-3 text-right tabular-nums text-slate-100">{fmt(g.total)}</td>
                      <td className="px-3 text-right tabular-nums text-slate-400">{parte(g.total, total)}</td>
                      <td className="pl-3 text-right">
                        <Variacion actual={g.total} base={g.base} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className={card} style={{ borderTop: `3px solid ${meta.color}` }}>
              <div className="flex items-center justify-between gap-2">
                <p className={rotulo}>Plata inmovilizada sin pedido</p>
                <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" style={{ color: meta.color, background: SOFT[meta.estado] }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
                  {ETIQUETA[meta.estado]}
                </span>
              </div>
              <p className="mt-2 text-3xl font-semibold tabular-nums" style={{ color: meta.color }}>
                {pesosM(valor)}
              </p>
              <p className="mt-1 text-sm text-slate-400">
                {year < ANIO_OBJETIVO ? 'Línea base' : `Objetivo ${MESES[m]}`} {pesosM(meta.objetivo)}
                <span className="ml-2 font-bold tabular-nums" style={{ color: meta.color }}>
                  {meta.texto}
                </span>
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {iBase === null ? '' : `vs ${MESES[iBase]} `}
                <Variacion actual={valor} base={deBase(() => true, 'valor')} />
              </p>
            </div>
            <div className={card}>
              <p className={rotulo}>Unidades sin pedido</p>
              <p className="mt-2 text-3xl font-semibold text-slate-100">{n0.format(sumar(actual, 'unidades'))}</p>
              {FAMILIAS.map(([nombre, prefijo]) => {
                const filas = actual.filter((f) => f.categoria.startsWith(prefijo));
                return (
                  <p key={nombre} className="mt-1 flex justify-between border-t border-slate-800 pt-1 text-xs text-slate-300">
                    <span>{nombre}</span>
                    <span className="tabular-nums">
                      {n0.format(sumar(filas, 'unidades'))} u · {pesosM(sumar(filas, 'valor'))}
                    </span>
                  </p>
                );
              })}
            </div>
            <div className={card} title={`Valor a costo × ${TASA_ANUAL}% anual ÷ 12. Es solo costo financiero: no incluye depósito ni obsolescencia.`}>
              <p className={rotulo}>Costo de tenerlo parado</p>
              <p className="mt-2 text-3xl font-semibold text-slate-100">
                {pesosM((valor * TASA_ANUAL) / 100 / 12)} <span className="text-base font-normal text-slate-400">/ mes</span>
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {pesosM((valor * TASA_ANUAL) / 100)} por año · tasa {TASA_ANUAL}% anual
              </p>
            </div>
          </div>

          <div className={card}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-100">Categorías y productos</h4>
                <p className="text-xs text-slate-400">Tocá una categoría para ver sus productos.</p>
              </div>
              <button type="button" className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-300" onClick={() => setAbiertas(abiertas.length ? [] : categorias.map((x) => x.c))}>
                Abrir / cerrar todo
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-400">
                  <tr>
                    <th className="px-2 py-2 text-left">Categoría / producto</th>
                    <th className="px-2 py-2 text-right">Unidades</th>
                    <th className="px-2 py-2 text-right">Valor a costo</th>
                    <th className="px-2 py-2 text-right">% del total</th>
                    <th className="px-2 py-2 text-right">{iBase === null ? '' : `vs ${MESES[iBase]}`}</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {categorias.map(({ c, filas }) => {
                    const abierta = abiertas.includes(c);
                    return (
                      <Fragment key={c}>
                        <tr className="cursor-pointer border-t border-slate-800 font-semibold hover:bg-slate-800/60" onClick={() => alternar(c)}>
                          <td className="px-2 py-2">
                            <button type="button" aria-expanded={abierta}>
                              {abierta ? '▾' : '▸'} {c}
                            </button>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">{n0.format(sumar(filas, 'unidades'))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{pesosM(sumar(filas, 'valor'))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{parte(sumar(filas, 'valor'), valor)}</td>
                          <td className="px-2 py-2 text-right">
                            <Variacion actual={sumar(filas, 'valor')} base={deBase((f) => f.categoria === c, 'valor')} />
                          </td>
                        </tr>
                        {abierta &&
                          filas.map((f) => (
                            <tr key={f.id} className="border-t border-slate-800 text-slate-300">
                              <td className="py-1.5 pl-7 pr-2">{f.nombre}</td>
                              <td className="px-2 text-right tabular-nums">{n0.format(f.unidades)}</td>
                              <td className="px-2 text-right tabular-nums">{pesos(f.valor)}</td>
                              <td className="px-2 text-right tabular-nums">{parte(f.valor, valor)}</td>
                              <td />
                            </tr>
                          ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function StockSinPedidoApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
