import { useMemo, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { useChartTheme } from '@/components/shared/useChartTheme';
import SelectorPeriodo, { type ValorSelector } from '@/components/shared/SelectorPeriodo';
import { anioActual, periodoActual } from '@/components/gerencia/PeriodPicker';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import { evolutivoAnual, maderaTotales, mesesDelRango, pctPoliester, poliesterTotales, rangoDe } from '@/lib/scrap-calc';
import { MADERA_SHEET_URL, POLIESTER_SHEET_URL, TIPOS_POLIESTER, type ScrapSheets } from '@/lib/scrap-sheets';
import { INDICADORES } from '@/lib/tablero-central/catalogo';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const COLOR_TIPO: Record<string, string> = { Amarillo: '#eab308', Azul: '#3b82f6', 'Rosado/Gris': '#ec4899', Naranja: '#f97316' };

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const kg = (v: number) => `${n1.format(v)} kg`;
const pct = (v: number | null) => (v == null ? '—' : `${n1.format(v)}%`);
const mesCorto = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;
const diaCorto = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;
const hoyAr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

const OBJETIVO_TABLERO = INDICADORES.find((i) => i.id === 'scrap')?.objetivo ?? null;

const TIP_MADERA =
  'Hoja de Google «Desperdicio» (Producción): una fila por pesada, con los kg de desperdicio de listones y de placas (chapadur y MDF). Dentro del período se suman los días pesados.';
const TIP_POLIESTER =
  'Hoja de Google «Histórico desperdicio». Una fila por mes con los kg de desperdicio de cada tipo (Amarillo, Azul, Rosado/Gris, Naranja). La hoja es mensual: un mes entra completo aunque el rango lo cubra a medias.';
const CONSUMO_POLI =
  'Consumo de Odoo: Existencias > Reportes > Historial de movimientos, categoría «PI / Block Espuma». Es lo que salió hacia Producción menos lo que volvió como sobrante. Los productos se agrupan: Amarillo, Azul (Hiper), Naranja, y Rosado/Gris suma Rosado + Gris claro + Gris oscuro.';
const CONSUMO_MADERA =
  'Consumo de Odoo: Existencias > Reportes > Historial de movimientos, categoría «Materia Prima / Madera», día por día (lo que salió a Producción menos lo que volvió). Los listones ya están en pie². Las placas están en m² y se pasan a kg con los kg por m² de la hoja: chapadur 3,07, MDF 15 mm 10,64 y MDF 9 mm 7,06.';
const TIP_PCT_POLI = `% de desperdicio = desperdicio de la hoja ÷ (consumo + desperdicio), la misma cuenta de la hoja. El consumo sale de Odoo.\n\n${CONSUMO_POLI}\n\nUn mes sin consumo en Odoo no entra en el porcentaje.`;
const TIP_PCT_LISTONES = `% de desperdicio de listones = pie² de desperdicio ÷ pie² consumidos.\n\nLos pie² de desperdicio son los kg de la hoja ÷ el peso de 1 pie² de la hoja (1,18 kg). Los pie² consumidos salen de Odoo.\n\n${CONSUMO_MADERA}`;
const TIP_PCT_PLACAS = `% de desperdicio de placas = kg de desperdicio (chapadur + MDF de la hoja) ÷ kg consumidos.\n\n${CONSUMO_MADERA}`;

function Ayuda({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Tip text={text} className="cursor-help border-b border-dotted border-slate-500">
      {children}
    </Tip>
  );
}

function Tarjeta({ titulo, tip, valor, sub, destacada }: { titulo: string; tip: string; valor: string; sub?: ReactNode; destacada?: boolean }) {
  return (
    <div className={`rounded-lg border bg-slate-900 p-4 ${destacada ? 'border-brand-500' : 'border-slate-800'}`}>
      <p className="text-xs uppercase tracking-wide text-slate-500">
        <Ayuda text={tip}>{titulo}</Ayuda>
      </p>
      <p className="mt-1 text-2xl font-semibold text-slate-100">{valor}</p>
      {sub && <p className="mt-1 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

const th = 'px-3 py-2 text-right text-xs font-medium text-slate-400';
const td = 'px-3 py-1.5 text-right tabular-nums text-slate-200';

function Inner() {
  const [sel, setSel] = useState<ValorSelector>({ anio: anioActual(), periodo: periodoActual(), del: '', al: '' });
  usePeriodoGerenciaDeUrl(
    (anio) => setSel((s) => ({ ...s, anio })),
    (periodo) => setSel((s) => ({ ...s, periodo, del: '', al: '' })),
  );
  const tema = useChartTheme();
  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [errorSync, setErrorSync] = useState<string | null>(null);
  async function forzarSync() {
    setSincronizando(true);
    setErrorSync(null);
    try {
      const res = await fetch('/api/scrap?refresh=1', { headers: { Accept: 'application/json' } });
      const body = (await res.json()) as { ok: boolean; data?: ScrapSheets; error?: string };
      if (!res.ok || !body.ok || !body.data) throw new Error(body.error ?? 'No se pudo sincronizar.');
      queryClient.setQueryData(['scrap'], body.data);
    } catch (err) {
      setErrorSync(err instanceof Error ? err.message : 'No se pudo sincronizar.');
    } finally {
      setSincronizando(false);
    }
  }
  const query = useApiQuery<ScrapSheets>(['scrap'], '/api/scrap');
  const data = query.data;
  const hoy = hoyAr();
  const rango = useMemo(() => rangoDe(sel, hoy), [sel, hoy]);
  const meses = mesesDelRango(rango);
  const anioEvolutivo = Number(rango.al.slice(0, 4));

  const calc = useMemo(() => {
    if (!data) return null;
    const m = maderaTotales(data.madera, data.consumoMadera, rango);
    const p = poliesterTotales(data.poliester, rango);
    const evolutivo = evolutivoAnual(data.madera, data.consumoMadera, data.poliester, anioEvolutivo).map((e) => ({ ...e, etiqueta: MESES[Number(e.mes.slice(5, 7)) - 1]!, enRango: meses.includes(e.mes) }));
    const dias = data.madera.dias.filter((d) => d.fecha >= rango.del && d.fecha <= rango.al);
    const consumoPorDia = new Map(data.consumoMadera.map((c) => [c.fecha, c]));
    const filasPoli = data.poliester.filter((x) => meses.includes(x.mes));
    const porMedida = new Map<string, number>();
    for (const c of data.consumoMadera) {
      if (c.fecha < rango.del || c.fecha > rango.al) continue;
      for (const [medida, v] of Object.entries(c.listones ?? {})) porMedida.set(medida, (porMedida.get(medida) ?? 0) + v);
    }
    const totalMedidas = [...porMedida.values()].reduce((s, x) => s + x, 0);
    const medidas = [...porMedida.entries()]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([medida, pie2]) => ({ medida, pie2: Math.round(pie2 * 10) / 10, pct: totalMedidas > 0 ? (pie2 / totalMedidas) * 100 : 0 }));
    return { m, p, evolutivo, medidas, dias, filasPoli, consumoPorDia };
  }, [data, rango, meses, anioEvolutivo]);

  const tooltipStyle = { background: tema.tooltipBg, border: `1px solid ${tema.tooltipBorder}`, borderRadius: 8, color: tema.tooltipText };
  const total = calc ? calc.m.kg + calc.p.desperdicioTotalKg : 0;
  const unSoloMes = meses.length === 1;
  const irAlMes = (mes: string) => setSel({ anio: Number(mes.slice(0, 4)), periodo: `M${Number(mes.slice(5, 7)) - 1}`, del: '', al: '' });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SelectorPeriodo {...sel} onChange={setSel} />
        <div className="flex flex-col items-end gap-1 text-xs text-slate-500">
          <button
            type="button"
            onClick={forzarSync}
            disabled={sincronizando}
            className="flex h-9 items-center gap-2 whitespace-nowrap rounded border border-slate-700 px-3 text-sm text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${sincronizando ? 'animate-spin' : ''}`} aria-hidden="true">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            {sincronizando ? 'Sincronizando…' : 'Forzar sincronización'}
          </button>
          {errorSync && <span className="text-red-300">{errorSync}</span>}
          <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
          <span>
            Fuentes:{' '}
            <a className="text-brand-500 hover:underline" href={MADERA_SHEET_URL} target="_blank" rel="noreferrer">
              hoja de madera
            </a>{' '}
            ·{' '}
            <a className="text-brand-500 hover:underline" href={POLIESTER_SHEET_URL} target="_blank" rel="noreferrer">
              hoja de poliéster
            </a>
          </span>
        </div>
      </div>

      {data?.avisoHojas && <p className="rounded-lg border border-status-red/40 bg-status-red/10 p-3 text-sm text-slate-300">{data.avisoHojas}</p>}
      {data?.avisoConsumo && <p className="rounded-lg border border-status-yellow/40 bg-status-yellow/10 p-3 text-sm text-slate-300">{data.avisoConsumo}</p>}
      {query.error && !data && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{(query.error as Error).message}</p>}
      {!data && !query.error && <p className="text-sm text-slate-400">Leyendo las hojas de Google…</p>}

      {data && calc && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <Tarjeta
              destacada
              titulo="Scrap total"
              tip={`Madera + poliéster del período, en kg.\n\nSolo entran los dos materiales que hoy tienen hoja de Google; tela, espuma, cáscara y nylon todavía no.${OBJETIVO_TABLERO ? `\n\nEl indicador PRO-01 del Tablero central tiene objetivo de ${n0.format(OBJETIVO_TABLERO)} kg para todos los materiales juntos.` : ''}`}
              valor={kg(total)}
              sub={OBJETIVO_TABLERO && unSoloMes ? `Objetivo del Tablero central: ${n0.format(OBJETIVO_TABLERO)} kg (todos los materiales)` : 'Madera + poliéster'}
            />
            <Tarjeta titulo="Madera" tip={TIP_MADERA} valor={kg(calc.m.kg)} sub={`Listones ${kg(calc.m.listonesKg)} · Placas ${kg(calc.m.placasKg)}`} />
            <Tarjeta titulo="Poliéster" tip={TIP_POLIESTER} valor={kg(calc.p.desperdicioTotalKg)} sub={TIPOS_POLIESTER.map((t, i) => `${t} ${n0.format(calc.p.desperdicioKg[i]!)}`).join(' · ')} />
            <Tarjeta titulo="% desperdicio poliéster" tip={TIP_PCT_POLI} valor={pct(calc.p.pct)} sub={calc.p.pct == null ? 'Sin consumo para este período' : `Desperdicio ${kg(calc.p.desperdicioConConsumoKg)} · Consumo ${kg(calc.p.consumoTotalKg)}${calc.p.mesesSinConsumo.length ? ` (sin ${calc.p.mesesSinConsumo.map(mesCorto).join(', ')})` : ''}`} />
            <Tarjeta titulo="% desperdicio listones" tip={TIP_PCT_LISTONES} valor={pct(calc.m.pctListones)} sub={calc.m.pctListones == null ? 'Sin consumo de listones' : `Desperdicio ${kg(calc.m.listonesKg)} (${n0.format(calc.m.pie2)} pie²) · Consumo ${n0.format(calc.m.consumoPie2)} pie² (${kg(calc.m.consumoPie2 * data.madera.kgPorPie2)})`} />
            <Tarjeta titulo="% desperdicio placas" tip={TIP_PCT_PLACAS} valor={pct(calc.m.pctPlacas)} sub={calc.m.pctPlacas == null ? 'Sin consumo de placas' : `Desperdicio ${kg(calc.m.placasKg)} · Consumo ${kg(calc.m.consumoPlacasKg)}`} />
          </div>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">
              <Ayuda text={`Kg de desperdicio mes a mes de ${anioEvolutivo}, madera y poliéster apilados. ${TIP_MADERA}\n\n${TIP_POLIESTER}`}>Evolutivo del año {anioEvolutivo}</Ayuda>
            </h3>
            <p className="mb-3 text-xs text-slate-500">Los meses del período elegido se ven más fuertes. Tocá una barra para quedarte con ese mes.</p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={calc.evolutivo} onClick={(e) => { const a = e as { activePayload?: { payload?: { mes?: string } }[] } | null; const mes = a?.activePayload?.[0]?.payload?.mes; if (mes) irAlMes(mes); }}>
                  <CartesianGrid stroke={tema.grid} vertical={false} />
                  <XAxis dataKey="etiqueta" stroke={tema.axis} fontSize={12} />
                  <YAxis stroke={tema.axis} fontSize={12} unit=" kg" width={70} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v, nombre) => [kg(Number(v)), String(nombre)]}
                    labelFormatter={(_, p) => { const x = p?.[0]?.payload as { mes: string; totalKg: number } | undefined; return x ? `${mesCorto(x.mes)} · total ${kg(x.totalKg)}` : ''; }}
                  />
                  <Legend />
                  <Bar dataKey="maderaKg" name="Madera" stackId="a" fill={tema.primary} cursor="pointer" />
                  <Bar dataKey="poliesterKg" name="Poliéster" stackId="a" fill={tema.warn} cursor="pointer" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <h3 className="mb-1 text-sm font-medium text-slate-200">
                <Ayuda text={TIP_PCT_POLI}>% de desperdicio de poliéster por tipo · {anioEvolutivo}</Ayuda>
              </h3>
              <p className="mb-3 text-xs text-slate-500">Un punto por mes con consumo cargado. Cada línea es un color de poliéster; la blanca es el total.</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={calc.evolutivo.map((e) => ({ etiqueta: e.etiqueta, total: e.poliesterPct, ...Object.fromEntries(TIPOS_POLIESTER.map((t, i) => [t, e.poliesterPctPorTipo[i] ?? null])) }))}>
                    <CartesianGrid stroke={tema.grid} vertical={false} />
                    <XAxis dataKey="etiqueta" stroke={tema.axis} fontSize={12} />
                    <YAxis stroke={tema.axis} fontSize={12} unit="%" width={50} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v) => [pct(Number(v)), '']} />
                    <Legend />
                    {TIPOS_POLIESTER.map((t) => (
                      <Line key={t} dataKey={t} name={t} stroke={COLOR_TIPO[t]} strokeWidth={2} dot={{ r: 3 }} connectNulls />
                    ))}
                    <Line dataKey="total" name="Total" stroke={tema.tooltipText} strokeWidth={3} strokeDasharray="5 3" dot={{ r: 3 }} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <h3 className="mb-1 text-sm font-medium text-slate-200">
                <Ayuda text={TIP_MADERA}>Madera por día</Ayuda>
              </h3>
              <p className="mb-3 text-xs text-slate-500">Kg pesados cada día dentro del período elegido, listones y placas.</p>
              {calc.dias.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">No hay pesadas diarias de madera en este período.</p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={calc.dias.map((d) => ({ dia: diaCorto(d.fecha), listones: d.listonesKg, placas: d.placasKg }))}>
                      <CartesianGrid stroke={tema.grid} vertical={false} />
                      <XAxis dataKey="dia" stroke={tema.axis} fontSize={12} />
                      <YAxis stroke={tema.axis} fontSize={12} unit=" kg" width={70} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v, nombre) => [kg(Number(v)), String(nombre)]} />
                      <Legend />
                      <Bar dataKey="listones" name="Listones" stackId="a" fill={tema.primary} />
                      <Bar dataKey="placas" name="Placas" stackId="a" fill={tema.secondary} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">
              <Ayuda text={`Pie² de cada listón que salió a Producción en el período, por medida (espesor x ancho · largo).\n\nLa hoja de desperdicio pesa el total sin separar por medida, así que acá se ve qué medidas se usan más —donde más puede perderse—, no cuánto se desperdicia de cada una. Para eso la hoja necesitaría una columna con la medida de cada pesada.\n\n${CONSUMO_MADERA}`}>Listones por medida</Ayuda>
            </h3>
            <p className="mb-3 text-xs text-slate-500">Consumo del período en pie², de la medida más usada a la menos usada. La hoja no registra el desperdicio por medida.</p>
            {calc.medidas.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No hay consumo de listones en este período.</p>
            ) : (
              <div style={{ height: Math.max(220, calc.medidas.length * 24 + 40) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={calc.medidas} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid stroke={tema.grid} horizontal={false} />
                    <XAxis type="number" stroke={tema.axis} fontSize={12} unit=" pie²" />
                    <YAxis type="category" dataKey="medida" stroke={tema.axis} fontSize={12} width={110} interval={0} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v, _n, item) => [`${n1.format(Number(v))} pie² (${n1.format((item.payload as { pct: number }).pct)}% del total)`, 'Consumo']} />
                    <Bar dataKey="pie2" name="Consumo" fill={tema.primary} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">
              <Ayuda text={`${TIP_POLIESTER}\n\n${TIP_PCT_POLI}`}>Poliéster mes a mes</Ayuda>
            </h3>
            <p className="mb-3 text-xs text-slate-500">Desperdicio en kg (hoja de Google) y consumo en kg (Odoo) de cada tipo.</p>
            {calc.filasPoli.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">La hoja de poliéster no tiene meses en este período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-800">
                      <th className="px-3 py-2 text-left text-xs font-medium text-slate-400">Mes</th>
                      {TIPOS_POLIESTER.map((t) => (
                        <th key={t} className={th} colSpan={3} style={{ color: COLOR_TIPO[t] }}>
                          {t}
                        </th>
                      ))}
                      <th className={th} colSpan={3}>Total</th>
                    </tr>
                    <tr className="border-b border-slate-800 text-[11px] text-slate-500">
                      <th />
                      {[...TIPOS_POLIESTER, 'Total'].flatMap((t) => [
                        <th key={`${t}d`} className="px-3 pb-2 text-right font-normal"><Ayuda text="Kg de desperdicio del mes, columna de la hoja.">Desp. kg</Ayuda></th>,
                        <th key={`${t}c`} className="px-3 pb-2 text-right font-normal"><Ayuda text={CONSUMO_POLI}>Cons. kg</Ayuda></th>,
                        <th key={`${t}p`} className="px-3 pb-2 text-right font-normal"><Ayuda text={TIP_PCT_POLI}>%</Ayuda></th>,
                      ])}
                    </tr>
                  </thead>
                  <tbody>
                    {calc.filasPoli.map((f) => {
                      const dT = f.desperdicioKg.reduce((s, x) => s + x, 0);
                      const cT = f.consumoKg.reduce((s, x) => s + x, 0);
                      return (
                        <tr key={f.mes} className="border-b border-slate-800/60 hover:bg-slate-800/40">
                          <td className="px-3 py-1.5 text-left font-medium text-slate-200">{mesCorto(f.mes)}</td>
                          {TIPOS_POLIESTER.flatMap((t, i) => [
                            <td key={`${t}d`} className={td}>{n1.format(f.desperdicioKg[i]!)}</td>,
                            <td key={`${t}c`} className={`${td} text-slate-400`}>{n0.format(f.consumoKg[i]!)}</td>,
                            <td key={`${t}p`} className={`${td} font-medium`}>{pct(pctPoliester(f.desperdicioKg[i]!, f.consumoKg[i]!))}</td>,
                          ])}
                          <td className={td}>{n1.format(dT)}</td>
                          <td className={`${td} text-slate-400`}>{n0.format(cT)}</td>
                          <td className={`${td} font-semibold`}>{pct(pctPoliester(dT, cT))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">
              <Ayuda text={`${TIP_MADERA}\n\n${CONSUMO_MADERA}`}>Madera: día por día</Ayuda>
            </h3>
            <p className="mb-3 text-xs text-slate-500">Desperdicio de la hoja y consumo de Odoo de cada día pesado, más el total del período.</p>
            {calc.dias.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No hay pesadas de madera en este período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-800">
                      <th className="px-3 py-2 text-left text-xs font-medium text-slate-400">Día</th>
                      <th className={th}><Ayuda text="Kg de listones pesados ese día, columna de la hoja.">Listones kg</Ayuda></th>
                      <th className={th}><Ayuda text="Kg de listones ÷ peso de 1 pie² de la hoja.">Listones pie²</Ayuda></th>
                      <th className={th}><Ayuda text={`Pie² de listones que salieron a Producción ese día en Odoo.\n\n${CONSUMO_MADERA}`}>Consumo pie²</Ayuda></th>
                      <th className={th}><Ayuda text={TIP_PCT_LISTONES}>% listones</Ayuda></th>
                      <th className={th}><Ayuda text="Kg de placas (chapadur y MDF) pesados ese día, columna de la hoja.">Placas kg</Ayuda></th>
                      <th className={th}><Ayuda text={`Kg de placas que salieron a Producción ese día en Odoo (m² × kg por m²).\n\n${CONSUMO_MADERA}`}>Consumo placas kg</Ayuda></th>
                      <th className={th}><Ayuda text={TIP_PCT_PLACAS}>% placas</Ayuda></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-800 bg-slate-800/40 font-semibold text-slate-100">
                      <td className="px-3 py-1.5 text-left">Total del período</td>
                      <td className={td}>{n1.format(calc.m.listonesKg)}</td>
                      <td className={td}>{n1.format(calc.m.pie2)}</td>
                      <td className={td}>{n0.format(calc.m.consumoPie2)}</td>
                      <td className={td}>{pct(calc.m.pctListones)}</td>
                      <td className={td}>{n1.format(calc.m.placasKg)}</td>
                      <td className={td}>{n0.format(calc.m.consumoPlacasKg)}</td>
                      <td className={td}>{pct(calc.m.pctPlacas)}</td>
                    </tr>
                    {[...calc.dias].reverse().map((d) => {
                      const c = calc.consumoPorDia.get(d.fecha);
                      const pie2 = d.listonesKg / data.madera.kgPorPie2;
                      return (
                        <tr key={d.fecha} className="border-b border-slate-800/60 text-slate-300 hover:bg-slate-800/30">
                          <td className="px-3 py-1 text-left">{diaCorto(d.fecha)}</td>
                          <td className={td}>{n1.format(d.listonesKg)}</td>
                          <td className={td}>{n1.format(pie2)}</td>
                          <td className={td}>{c ? n0.format(c.pie2) : '—'}</td>
                          <td className={td}>{c && c.pie2 > 0 ? pct((pie2 / c.pie2) * 100) : '—'}</td>
                          <td className={td}>{n1.format(d.placasKg)}</td>
                          <td className={td}>{c ? n0.format(c.placasKg) : '—'}</td>
                          <td className={td}>{c && c.placasKg > 0 ? pct((d.placasKg / c.placasKg) * 100) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function ScrapApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
