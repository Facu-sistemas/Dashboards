import { useEffect, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import CabeceraPeriodo from '@/components/gerencia/CabeceraPeriodo';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';

interface CargaDia {
  fecha: string;
  m3: number;
  pickings: number;
}

interface CargaLogisticaResult {
  hoy: string;
  horaActual: number;
  jornada: { inicio: number; fin: number };
  esDiaHabil: boolean;
  m3Hoy: number;
  pickingsHoy: number;
  objetivoDia: number;
  objetivoAEstaHora: number;
  faltaHoy: number;
  horasRestantes: number;
  ritmoNecesarioM3h: number;
  diasHabilesMes: number;
  diasHabilesCerrados: number;
  m3Mes: number;
  capacidadAcumulada: number;
  eficienciaPct: number | null;
  eficienciaObjetivoPct: number;
  objetivoMensualM3: number;
  porDia: CargaDia[];
  facturacion: {
    colchones: { real: number; objetivo: number };
    sillonesUE: { real: number; objetivo: number };
  };
  conversion: { m3PorColchon: number; m3PorUeSillon: number; mesesBase: string[] };
}

interface CargaCamion {
  id: string;
  fecha: string;
  zona: string;
  patente: string;
  m3: number;
  ajusteM3: number;
  capacidad: number | null;
  pct: number | null;
  remitos: number;
  remitosSinDespachar: number;
}

interface CargaRealMes {
  year: number;
  desde: number;
  hasta: number;
  camiones: number;
  m3: number;
  capacidad: number;
  pct: number | null;
  porCarga: CargaCamion[];
  sinCapacidad: string[];
  facturacion: {
    colchones: { real: number; objetivo: number };
    sillonesUE: { real: number; objetivo: number };
  };
}

const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "T4 2026 (oct–dic)", "nov 2026" o "Acumulado 2026 (ene–nov)", según el período elegido. */
function etiquetaPeriodo(per: string, year: number, desde: number, hasta: number): string {
  if (per.startsWith('M')) return `${MESES_CORTO[desde]} ${year}`;
  const rango = desde === hasta ? MESES_CORTO[desde] : `${MESES_CORTO[desde]}–${MESES_CORTO[hasta]}`;
  return per === 'ACU' ? `Acumulado ${year} (${rango})` : `${per} ${year} (${rango})`;
}

const REFRESH_MS = 2 * 60 * 1000;
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

function fmtHora(h: number): string {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

const fmtFechaCorta = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

function KpiCard({ label, children, sub, highlight }: { label: string; children: ReactNode; sub?: ReactNode; highlight?: boolean }) {
  return (
    <div className={`rounded-lg border p-4 ${highlight ? 'border-status-green/60 bg-slate-900' : 'border-slate-800 bg-slate-900'}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-slate-100">{children}</p>
      {sub && <p className="mt-1 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

function ProgressBar({ pct, color, marker }: { pct: number; color: string; marker?: number }) {
  return (
    <div className="relative h-3 w-full rounded-full bg-slate-800">
      <div className="h-3 rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} />
      {marker !== undefined && (
        <div className="absolute -top-1 h-5 w-0.5 bg-status-yellow" style={{ left: `${Math.min(100, Math.max(0, marker))}%` }} />
      )}
    </div>
  );
}

function colorPct(pct: number | null): string {
  if (pct === null) return 'rgb(var(--slate-600))';
  if (pct >= 95) return 'rgb(var(--status-green))';
  if (pct >= 75) return 'rgb(var(--status-yellow))';
  return 'rgb(var(--status-red))';
}

function MensualCard({ label, desc, pct, left, right, hint }: { label: string; desc: string; pct: number | null; left: string; right: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={hint}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-xs text-slate-500">{desc}</p>
      <p className="mt-3 text-4xl font-semibold text-slate-100">{pct === null ? '—' : `${n1.format(pct)}%`}</p>
      <div className="mt-3">
        <ProgressBar pct={pct ?? 0} color={colorPct(pct)} />
      </div>
      <div className="mt-2 flex justify-between text-xs text-slate-400">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}

interface CargaMesEvolutivo {
  mes: string;
  m3: number;
  objetivoM3: number;
  diasHabiles: number;
  porDia: CargaDia[];
}

const HINT_M3 =
  'm³ de los movimientos de stock WH/Existencias → WH/Salida en estado Hecho (Odoo), por la fecha efectiva del traslado × volumen del producto.\n' +
  'El objetivo del mes son las unidades consensuadas de colchones y sillones (tablero de gestión) convertidas a m³ con los promedios actuales por unidad, repartidas en los días hábiles.';

/** m³ cargados: evolutivo del año (click en una barra para elegir el mes) y día por día del mes elegido. */
function CargaEvolutivo({ year, mesPicker }: { year: number; mesPicker: number }) {
  const t = useChartTheme();
  const q = useApiQuery<{ year: number; meses: CargaMesEvolutivo[] }>(['logistica-carga-evolutivo', year], `/api/logistica-carga-evolutivo?year=${year}`);
  const [elegido, setElegido] = useState(mesPicker);
  // El selector de período de arriba también mueve el gráfico.
  useEffect(() => setElegido(mesPicker), [mesPicker, year]);
  const meses = q.data?.meses ?? [];
  const mes = meses.find((m) => Number(m.mes.slice(5, 7)) - 1 === elegido) ?? meses[meses.length - 1];
  const objetivoDiario = mes && mes.diasHabiles > 0 ? mes.objetivoM3 / mes.diasHabiles : 0;
  const tooltip = { background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 };

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-5">
      <h3 className="text-base font-semibold text-slate-100" title={HINT_M3}>
        m³ cargados · evolutivo {year}
      </h3>
      {q.isError && !q.data ? (
        <p className="text-sm text-red-300">No se pudo cargar el evolutivo: {(q.error as Error).message}</p>
      ) : !mes ? (
        <div className="mt-3 h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-400">Mes a mes contra el objetivo. Click en una barra para ver ese mes día por día.</p>
          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={meses.map((m) => ({ ...m, nombre: MESES_CORTO[Number(m.mes.slice(5, 7)) - 1], m3R: Math.round(m.m3) }))} margin={{ top: 18, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                <YAxis stroke={t.axis} fontSize={12} width={50} />
                <Tooltip
                  contentStyle={tooltip}
                  labelStyle={{ color: t.tooltipText }}
                  formatter={(v, _n, item) => {
                    const m = item.payload as CargaMesEvolutivo;
                    const pct = m.objetivoM3 > 0 ? ` · ${n0.format((m.m3 / m.objetivoM3) * 100)}% del objetivo de ${n0.format(m.objetivoM3)} m³` : '';
                    return [`${n0.format(Number(v))} m³${pct}`, 'Cargado'];
                  }}
                />
                <Bar dataKey="m3R" isAnimationActive={false} cursor="pointer" onClick={(_d, i) => setElegido(Number(meses[i]!.mes.slice(5, 7)) - 1)}>
                  {meses.map((m) => (
                    <Cell key={m.mes} fill={t.primary} fillOpacity={m.mes === mes.mes ? 1 : 0.4} />
                  ))}
                  <LabelList dataKey="m3R" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => n0.format(Number(v))} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-100">Día por día</h4>
            <label className="flex items-center gap-2 text-xs text-slate-400">
              Mes
              <select value={Number(mes.mes.slice(5, 7)) - 1} onChange={(e) => setElegido(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200">
                {meses.map((m) => (
                  <option key={m.mes} value={Number(m.mes.slice(5, 7)) - 1}>
                    {MESES_CORTO[Number(m.mes.slice(5, 7)) - 1]} {year}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mb-2 text-xs text-slate-400">
            {n0.format(mes.m3)} m³ cargados · objetivo del mes {n0.format(mes.objetivoM3)} m³ en {mes.diasHabiles} días hábiles
          </p>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mes.porDia.map((d) => ({ dia: fmtFechaCorta(d.fecha), m3: Math.round(d.m3 * 10) / 10, pickings: d.pickings }))} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                <XAxis dataKey="dia" stroke={t.axis} fontSize={12} />
                <YAxis stroke={t.axis} fontSize={12} width={50} />
                <Tooltip
                  contentStyle={tooltip}
                  labelStyle={{ color: t.tooltipText }}
                  formatter={(v, _n, item) => [`${n1.format(Number(v))} m³ · ${(item.payload as { pickings: number }).pickings} pickings`, 'Cargado']}
                />
                {objetivoDiario > 0 && (
                  <ReferenceLine y={objetivoDiario} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Objetivo ${n0.format(objetivoDiario)} m³`, fill: t.warn, fontSize: 11, position: 'insideTopRight' }} />
                )}
                <Bar dataKey="m3" fill={t.primary} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}

interface EficienciaPunto {
  mes: string;
  parcial: boolean;
  cargas: number;
  m3: number;
  capacidad: number;
  cargasConCapacidad: number;
  pct: number | null;
  sinCapacidad: string[];
}

const HINT_TENDENCIA =
  'Eficiencia mensual = 100 × Σ m³ cargados de las cargas del mes ÷ Σ capacidad nominal del camión de cada carga (cada viaje cuenta una vez; no es promedio de porcentajes).\n' +
  'Mismas fuentes y misma lógica que la eficiencia real de arriba (LOG 07): planilla REGISTRO DE CARGAS (CARGAS, PedidosPorCarga, AJUSTES CARGAS, CAMIONES) y m³ de Odoo de los remitos a clientes en estado Hecho.\n' +
  'Un mes sin cargas queda sin dato (no es 0 %). Las cargas cuya patente no tiene capacidad cargada no entran en el porcentaje y se avisan en el tooltip. El mes en curso es parcial.';

/** Eficiencia de carga de los últimos 12 meses móviles contra la meta de 95 %. */
function EficienciaTendencia() {
  const t = useChartTheme();
  const q = useApiQuery<{ corte: string; objetivo: number; meses: EficienciaPunto[] }>(['logistica-carga-eficiencia'], '/api/logistica-carga-eficiencia');
  const tooltip = { background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 };
  const datos = (q.data?.meses ?? []).map((m) => ({ ...m, nombre: `${MESES_CORTO[Number(m.mes.slice(5, 7)) - 1]} ${m.mes.slice(2, 4)}${m.parcial ? '*' : ''}`, y: m.pct === null ? null : Math.round(m.pct * 10) / 10 }));
  const objetivo = q.data?.objetivo ?? 95;
  const colorPunto = (pct: number | null) => (pct === null ? t.axis : pct >= objetivo ? t.secondary : pct >= 75 ? t.warn : t.danger);
  const valores = datos.map((d) => d.y).filter((v): v is number => v !== null);
  const minY = Math.min(85, Math.floor((Math.min(...valores, objetivo) - 2) / 5) * 5);
  const maxY = Math.max(100, Math.ceil(Math.max(...valores, objetivo) / 5) * 5);
  const marcas = Array.from({ length: (maxY - minY) / 5 + 1 }, (_, i) => minY + i * 5);
  const parcial = datos.find((d) => d.parcial);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-5">
      <h3 className="text-base font-semibold text-slate-100" title={HINT_TENDENCIA}>
        Eficiencia de carga · últimos 12 meses
      </h3>
      <p className="mb-3 text-xs text-slate-400">Σ m³ cargados ÷ Σ capacidad de las mismas cargas × 100. Línea punteada: objetivo {n0.format(objetivo)} %.</p>
      {q.isError && !q.data ? (
        <p className="text-sm text-red-300">No se pudo cargar la tendencia: {(q.error as Error).message}</p>
      ) : !q.data ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={datos} margin={{ top: 18, right: 24, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                <YAxis stroke={t.axis} fontSize={12} width={50} domain={[minY, maxY]} ticks={marcas} tickFormatter={(v) => `${v} %`} />
                <Tooltip
                  contentStyle={tooltip}
                  labelStyle={{ color: t.tooltipText }}
                  content={({ active, payload }) => {
                    const p = active ? (payload?.[0]?.payload as (EficienciaPunto & { nombre: string }) | undefined) : undefined;
                    if (!p) return null;
                    return (
                      <div className="rounded-lg border px-3 py-2 text-xs" style={tooltip}>
                        <p className="font-semibold" style={{ color: t.tooltipText }}>{p.nombre}{p.parcial ? ' · mes parcial' : ''}</p>
                        {p.pct === null ? (
                          <p style={{ color: t.tooltipText }}>Sin dato (no hay cargas con capacidad en el mes)</p>
                        ) : (
                          <p style={{ color: t.tooltipText }}>
                            <b>{n1.format(p.pct)} %</b> · {n0.format(p.m3)} m³ sobre {n0.format(p.capacidad)} m³ de capacidad
                          </p>
                        )}
                        <p style={{ color: t.tooltipText }}>{p.cargas} cargas ({p.cargasConCapacidad} con capacidad)</p>
                        {p.sinCapacidad.length > 0 && <p style={{ color: t.warn }}>Sin capacidad cargada: {p.sinCapacidad.join(', ')}</p>}
                        <p style={{ color: t.axisSecondary }}>Corte {fmtFecha(q.data!.corte)}</p>
                      </div>
                    );
                  }}
                />
                <ReferenceLine y={objetivo} stroke={t.secondary} strokeDasharray="5 5" label={{ value: `Objetivo ${n0.format(objetivo)} %`, fill: t.secondary, fontSize: 11, position: 'insideTopLeft' }} />
                <Line
                  type="monotone"
                  dataKey="y"
                  stroke={t.primary}
                  strokeWidth={2}
                  connectNulls={false}
                  isAnimationActive={false}
                  dot={(props: { cx?: number; cy?: number; payload?: { pct: number | null }; index?: number }) =>
                    props.cx === undefined || props.cy === undefined || props.payload?.pct === null ? <g key={props.index} /> : <circle key={props.index} cx={props.cx} cy={props.cy} r={5} fill={colorPunto(props.payload?.pct ?? null)} stroke={t.primary} strokeWidth={1} />
                  }
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Verde: cumple el objetivo · amarillo: entre 75 % y el objetivo · rojo: menos de 75 % (mismo criterio que la eficiencia real de arriba). Los meses sin cargas quedan sin punto.
            {parcial ? ` * ${parcial.nombre.replace('*', '')} es un mes parcial (corte ${fmtFecha(q.data.corte)}).` : ''}
          </p>
        </>
      )}
    </section>
  );
}

const fmtFecha = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

const HINT_EFICIENCIA =
  'Eficiencia real de carga (la del Power BI de logística): m³ despachados en los camiones del mes ÷ capacidad máxima de esos camiones.\n' +
  'Qué remito va en qué camión sale de la planilla REGISTRO DE CARGAS (pestañas CARGAS y PedidosPorCarga); los m³ salen de Odoo (remitos a clientes en estado Hecho × volumen del producto) más los ajustes de AJUSTES CARGAS. La capacidad sale de la pestaña CAMIONES.\n' +
  'Los camiones se cuentan por la fecha de la carga.';

function CamionesTabla({ real }: { real: CargaRealMes }) {
  if (real.porCarga.length === 0) return <p className="text-sm text-slate-400">Todavía no hay cargas registradas en la planilla para este período.</p>;
  const th = 'px-2 py-2 text-left font-semibold';
  const td = 'px-2 py-1.5';
  return (
    <div className="max-h-[28rem] overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <th className={th}>Fecha</th>
            <th className={th}>Carga</th>
            <th className={th}>Zona</th>
            <th className={th}>Patente</th>
            <th className={`${th} text-right`} title="m³ de los remitos de la carga entregados a clientes en Odoo, más el ajuste de la planilla">m³</th>
            <th className={`${th} text-right`} title="Capacidad máxima del camión (pestaña CAMIONES de la planilla)">Capacidad</th>
            <th className={`${th} text-right`} title="m³ ÷ capacidad del camión">%</th>
            <th className={`${th} text-right`} title="Remitos de la planilla asignados a la carga. Entre paréntesis, los que Odoo todavía no tiene hechos con destino cliente">Remitos</th>
          </tr>
        </thead>
        <tbody>
          {real.porCarga.map((c) => (
            <tr key={c.id} className="border-t border-slate-800 text-slate-200">
              <td className={td}>{fmtFecha(c.fecha)}</td>
              <td className={td}>{c.id}</td>
              <td className={td}>{c.zona}</td>
              <td className={td}>{c.patente}</td>
              <td className={`${td} text-right`} title={c.ajusteM3 !== 0 ? `Incluye un ajuste de ${n2.format(c.ajusteM3)} m³ de AJUSTES CARGAS` : undefined}>
                {n2.format(c.m3)}
                {c.ajusteM3 !== 0 && <span className="text-status-yellow">*</span>}
              </td>
              <td className={`${td} text-right`}>{c.capacidad === null ? <span className="text-status-red">sin dato</span> : n2.format(c.capacidad)}</td>
              <td className={`${td} text-right font-semibold`} style={{ color: colorPct(c.pct) }}>
                {c.pct === null ? '—' : `${n1.format(c.pct)}%`}
              </td>
              <td className={`${td} text-right ${c.remitosSinDespachar > 0 ? 'text-status-yellow' : ''}`}>
                {c.remitos}
                {c.remitosSinDespachar > 0 && ` (${c.remitosSinDespachar})`}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-700 font-semibold text-slate-100">
            <td className={td} colSpan={4}>Total · {real.camiones} camiones</td>
            <td className={`${td} text-right`}>{n2.format(real.m3)}</td>
            <td className={`${td} text-right`}>{n2.format(real.capacidad)}</td>
            <td className={`${td} text-right`}>{real.pct === null ? '—' : `${n1.format(real.pct)}%`}</td>
            <td className={td} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Inner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const desde = idxs.length ? idxs[0]! : 0;
  const hasta = idxs.length ? idxs[idxs.length - 1]! : 0;
  const query = useApiQuery<CargaLogisticaResult>(['logistica-carga'], '/api/logistica-carga');
  const realQuery = useApiQuery<CargaRealMes>(['logistica-carga-real', year, desde, hasta], `/api/logistica-carga-real?year=${year}&desde=${desde}&hasta=${hasta}`);
  // Comparte caché con el evolutivo de m³ de más abajo: alimenta la cabecera estándar (m³ cargados del mes ÷ objetivo del mes).
  const evolutivo = useApiQuery<{ year: number; meses: CargaMesEvolutivo[] }>(['logistica-carga-evolutivo', year], `/api/logistica-carga-evolutivo?year=${year}`);
  const { refetch } = query;
  const { refetch: refetchReal } = realQuery;
  useEffect(() => {
    // Con la pestaña oculta no se consulta (cada consulta es una invocación en Vercel).
    const id = setInterval(() => {
      if (!document.hidden) {
        void refetch();
        void refetchReal();
      }
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [refetch, refetchReal]);
  const real = realQuery.data;

  const d = query.data;
  if (query.isError && !d) {
    return (
      <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
        No se pudieron cargar los datos: {(query.error as Error).message}
      </p>
    );
  }
  if (!d) return <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />;

  const pctDia = d.objetivoDia > 0 ? (d.m3Hoy / d.objetivoDia) * 100 : 0;
  const pctEsperado = d.objetivoDia > 0 ? (d.objetivoAEstaHora / d.objetivoDia) * 100 : 0;
  const delta = d.m3Hoy - d.objetivoAEstaHora;
  const estado = !d.esDiaHabil ? 'DÍA NO HÁBIL' : delta >= 0 ? 'ADELANTADO' : 'ATRASADO';
  const estadoClass = !d.esDiaHabil ? 'text-slate-400' : delta >= 0 ? 'text-status-green' : 'text-status-red';
  const col = real?.facturacion.colchones ?? d.facturacion.colchones;
  const sil = real?.facturacion.sillonesUE ?? d.facturacion.sillonesUE;
  const pct = (r: number, o: number) => (o > 0 ? (r / o) * 100 : null);
  const eficienciaReal = real?.pct ?? null;
  const brecha = eficienciaReal === null ? null : eficienciaReal - d.eficienciaObjetivoPct;

  const hoyMes = d.hoy.slice(0, 7);
  const pctMes = (i: number) => {
    const m = evolutivo.data?.meses.find((x) => Number(x.mes.slice(5, 7)) - 1 === i);
    return m && m.objetivoM3 > 0 ? (m.m3 / m.objetivoM3) * 100 : null;
  };
  const hastaCab = idxs.length ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  const pctRango = (a: number, b: number) => {
    const ms = (evolutivo.data?.meses ?? []).filter((x) => { const i = Number(x.mes.slice(5, 7)) - 1; return i >= a && i <= b; });
    const o = ms.reduce((x, m) => x + m.objetivoM3, 0);
    return o > 0 ? (ms.reduce((x, m) => x + m.m3, 0) / o) * 100 : null;
  };

  return (
    <div className="flex flex-col gap-6">
      <CabeceraPeriodo
        titulo="Avance de carga"
        anio={year}
        onAnioChange={setYear}
        nMeses={nMeses}
        periodo={per}
        onChange={setPer}
        indicador="m³ cargados vs objetivo del mes"
        meses={Array.from({ length: 12 }, (_, i) => ({ pct: i < nMeses ? pctMes(i) : null, enCurso: `${year}-${String(i + 1).padStart(2, '0')}` === hoyMes }))}
        acumulado={{ hasta: hastaCab, pct: pctRango(0, hastaCab), detalle: [1, 2, 3, 4].map((q) => ({ label: `Q${q}`, pct: (q - 1) * 3 <= hastaCab ? pctRango((q - 1) * 3, Math.min(q * 3 - 1, hastaCab)) : null })) }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-400">
          {d.hoy.split('-').reverse().join('/')} · {fmtHora(d.horaActual)} · jornada {fmtHora(d.jornada.inicio)}–{fmtHora(d.jornada.fin)} · se actualiza solo cada 2 min
        </p>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      <section>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Seguimiento del día</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard
            label="m³ validados hoy"
            highlight
            sub={
              d.esDiaHabil ? (
                <span className={delta >= 0 ? 'text-status-green' : 'text-status-red'}>
                  {delta >= 0 ? '▲' : '▼'} {n1.format(Math.abs(delta))} m³ {delta >= 0 ? 'sobre' : 'bajo'} el ritmo esperado · {d.pickingsHoy} pickings
                </span>
              ) : (
                'Hoy no es día hábil'
              )
            }
          >
            {n0.format(d.m3Hoy)} <span className="text-lg text-slate-400">m³</span>
          </KpiCard>
          <KpiCard label="Objetivo a esta hora" sub="Según horas productivas transcurridas">
            {n0.format(d.objetivoAEstaHora)} <span className="text-lg text-slate-400">m³</span>
          </KpiCard>
          <KpiCard label="Objetivo del día" sub={`Faltan ${n0.format(d.faltaHoy)} m³ para completar`}>
            {n0.format(d.objetivoDia)} <span className="text-lg text-slate-400">m³</span>
          </KpiCard>
          <KpiCard label="Ritmo necesario" sub={`Para alcanzar el objetivo a las ${fmtHora(d.jornada.fin)}`}>
            {n1.format(d.ritmoNecesarioM3h)} <span className="text-lg text-slate-400">m³/h</span>
          </KpiCard>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Progreso del objetivo diario</h3>
            <p className="text-xs text-slate-400">Volumen contabilizado al validar el picking completo</p>
          </div>
          <span className={`rounded border border-slate-700 px-3 py-1 text-xs font-bold ${estadoClass}`}>{estado}</span>
        </div>
        <div className="mt-4 flex items-end justify-between">
          <p className="text-5xl font-semibold text-slate-100">
            {n1.format(pctDia)}%<span className="ml-2 text-sm font-normal text-slate-400">completado</span>
          </p>
          <p className="text-sm text-slate-400">
            {n0.format(d.m3Hoy)} / {n0.format(d.objetivoDia)} m³
          </p>
        </div>
        <div className="mt-4">
          <ProgressBar pct={pctDia} color="rgb(var(--status-green))" marker={pctEsperado} />
        </div>
        <p className="mt-2 text-xs text-status-yellow" style={{ paddingLeft: `${Math.min(85, Math.max(0, pctEsperado - 6))}%` }}>
          Esperado: {n0.format(d.objetivoAEstaHora)} m³
        </p>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Resultado del período · {etiquetaPeriodo(per, year, desde, hasta)}</h3>
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <MensualCard
            label="Eficiencia de carga"
            desc="m³ en camiones / capacidad de los camiones"
            hint={HINT_EFICIENCIA}
            pct={eficienciaReal}
            left={real ? `${n0.format(real.m3)} m³ en ${real.camiones} camiones · objetivo ${d.eficienciaObjetivoPct}%` : 'Cargando…'}
            right={brecha === null ? '' : `Brecha: ${brecha >= 0 ? '+' : '−'}${n1.format(Math.abs(brecha))} pp`}
          />
          <MensualCard
            label="Colchones facturados"
            desc="Cantidad facturada contra cantidad objetivo"
            pct={pct(col.real, col.objetivo)}
            left={`Facturados: ${n0.format(col.real)}`}
            right={`Objetivo: ${n0.format(col.objetivo)} un.`}
          />
          <MensualCard
            label="Sillones facturados"
            desc="Cantidad equivalente contra cantidad objetivo"
            pct={pct(sil.real, sil.objetivo)}
            left={`Facturados: ${n0.format(sil.real)} eq.`}
            right={`Objetivo: ${n0.format(sil.objetivo)} eq.`}
          />
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-5">
        <h3 className="text-base font-semibold text-slate-100">Camiones del período · {etiquetaPeriodo(per, year, desde, hasta)}</h3>
        <p className="mb-3 text-xs text-slate-400">
          Detalle de la eficiencia de carga del período elegido: cada fila es un camión de la planilla REGISTRO DE CARGAS, con los m³ que Odoo registra como entregados en sus remitos.
          {real && real.sinCapacidad.length > 0 && (
            <span className="text-status-red"> Sin capacidad en la pestaña CAMIONES: {real.sinCapacidad.join(', ')} (suman m³ pero no capacidad).</span>
          )}
        </p>
        {realQuery.isError && !real ? (
          <p className="text-sm text-red-300">No se pudo cargar la eficiencia real: {(realQuery.error as Error).message}</p>
        ) : real ? (
          <CamionesTabla real={real} />
        ) : (
          <div className="h-40 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
        )}
      </section>

      <CargaEvolutivo year={year} mesPicker={hasta} />

      <EficienciaTendencia />

      <p className="text-xs text-slate-500">
        Objetivo m³ = objetivo mensual de facturación (colchones en unidades × {n2.format(d.conversion.m3PorColchon)} m³/colchón + sillones en UE × {n2.format(d.conversion.m3PorUeSillon)} m³/UE, promedios de {d.conversion.mesesBase.join(', ')}) ÷ días hábiles del mes.
        Criterio diario: movimientos WH/Existencias → WH/Salida contabilizados únicamente al pasar a estado Hecho.
      </p>
    </div>
  );
}

export default function AvanceCargaApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
