import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { formatCompactCurrency, formatNumber } from '@/components/gerencia/format';
import { META_A_PCT, MESES_ES, MESES_MIN_A, type GrupoAMes, type ModoPeriodo, type MovimientoMes } from './cartera-clientes-calc';
import { Panel, colorNeto, conSigno, semaforo } from './CarteraPiezas';

export interface Periodo {
  anio: number;
  mes: number;
  modo: ModoPeriodo;
}

interface Props {
  periodo: Periodo;
  onPeriodo: (p: Periodo) => void;
  anios: number[];
  /** Meses del período elegido que ya tienen datos (0 = enero). */
  meses: number[];
  movs: MovimientoMes[];
  grupoA: GrupoAMes[];
  /** Meta de cada mes del año; null si no está cargada en Odoo. */
  metas: (number | null)[];
  metasError: boolean;
  fuente: string;
  periodoActivo: number;
  montoMinimo: number;
}

const MODOS: { v: ModoPeriodo; label: string }[] = [
  { v: 'mes', label: 'Mes' },
  { v: 'q1', label: 'Q1' },
  { v: 'q2', label: 'Q2' },
  { v: 'q3', label: 'Q3' },
  { v: 'q4', label: 'Q4' },
  { v: 'acum', label: 'Acumulado' },
];

const selectCls = 'rounded border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';
const corto = (mes: number) => MESES_ES[mes]!.slice(0, 3).toLowerCase();
// Se trunca para que un 99,6% no se lea como 100% cumplido.
const pctTxt = (p: number | null) => (p === null ? '—' : `${Math.floor(p + 1e-9)}%`);

function SelectorPeriodo({ periodo, onPeriodo, anios }: Pick<Props, 'periodo' | 'onPeriodo' | 'anios'>) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <span className="text-sm text-slate-400">Período</span>
      <select aria-label="Año" value={periodo.anio} onChange={(e) => onPeriodo({ ...periodo, anio: Number(e.target.value) })} className={selectCls}>
        {anios.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      <select aria-label="Mes" value={periodo.mes} onChange={(e) => onPeriodo({ ...periodo, mes: Number(e.target.value), modo: 'mes' })} className={selectCls}>
        {MESES_ES.map((m, i) => (
          <option key={m} value={i}>
            {m}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap overflow-hidden rounded border border-slate-700" role="group" aria-label="Agrupar por">
        {MODOS.map((m) => (
          <button
            key={m.v}
            type="button"
            aria-pressed={periodo.modo === m.v}
            title={m.v === 'acum' ? 'De enero al mes elegido' : undefined}
            onClick={() => onPeriodo({ ...periodo, modo: m.v })}
            className={`px-3.5 py-2 text-sm font-semibold ${periodo.modo === m.v ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function BarraCumplimiento({ pct }: { pct: number | null }) {
  return (
    <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
      <div className={`h-full rounded-full ${semaforo(pct).barra}`} style={{ width: `${Math.min(pct ?? 0, 100)}%` }} />
    </div>
  );
}

function Estado({ pct, sinDatos }: { pct: number | null; sinDatos?: string }) {
  const s = semaforo(pct);
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className={`h-4 w-4 rounded-full ${s.barra}`} />
      <strong className="text-sm text-slate-100">{pct === null ? (sinDatos ?? s.estado) : s.estado}</strong>
    </div>
  );
}

interface BarraMes {
  valor: string;
  pct: number | null;
}

/** Doce barras de cumplimiento; al tocar una se elige ese mes. */
function BarrasMensuales({ barras, meses, onMes }: { barras: BarraMes[]; meses: number[]; onMes: (mes: number) => void }) {
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <div className="grid min-w-[30rem] grid-cols-12 gap-1">
          {barras.map((b, i) => {
            const on = meses.includes(i);
            return (
              <button
                key={i}
                type="button"
                onClick={() => onMes(i)}
                aria-pressed={on}
                aria-label={`${MESES_ES[i]}: ${b.pct === null ? 'sin datos' : `cumplimiento ${pctTxt(b.pct)}, ${b.valor}`}`}
                className={`flex flex-col items-stretch gap-1 rounded border px-0.5 py-1.5 text-center text-slate-200 ${on ? 'border-brand-400 bg-brand-500/20' : 'border-transparent hover:border-slate-700'}`}
              >
                <span className="text-[11px] font-bold tabular-nums">{pctTxt(b.pct)}</span>
                <span className="flex h-20 items-end">
                  <span
                    className={`block w-full rounded ${semaforo(b.pct).barra}`}
                    style={{ height: `${b.pct === null ? 8 : Math.max(8, (Math.min(b.pct, 115) / 115) * 80)}px` }}
                  />
                </span>
                <span className="text-[11px] tabular-nums">{b.valor}</span>
                <span className="text-[11px] text-slate-400">{corto(i)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-[11px] text-slate-400">Verde 100% o más · amarillo 90% a 99% · rojo menos de 90%</p>
    </>
  );
}

function ActivosPorMesChart({ movs, metas }: { movs: MovimientoMes[]; metas: (number | null)[] }) {
  const theme = useChartTheme();
  let acum = 0;
  const data = movs.map((m, i) => {
    acum += m.cierre;
    return { label: corto(m.mes), activos: m.cierre, acumulado: Math.round((acum / (i + 1)) * 10) / 10, meta: metas[m.mes] ?? undefined };
  });
  return (
    <div className="mt-4">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
          <XAxis dataKey="label" stroke={theme.axis} fontSize={12} />
          <YAxis stroke={theme.axis} fontSize={12} allowDecimals={false} domain={['auto', 'auto']} />
          <Tooltip
            contentStyle={{ background: theme.tooltipBg, border: `1px solid ${theme.tooltipBorder}`, borderRadius: 8 }}
            labelStyle={{ color: theme.tooltipText }}
            itemStyle={{ color: theme.tooltipText }}
          />
          <Legend />
          <Line type="linear" dataKey="activos" name="Activos del mes" stroke={theme.primary} strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
          <Line type="linear" dataKey="acumulado" name="Promedio acumulado" stroke={theme.warn} strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
          <Line type="linear" dataKey="meta" name="Meta del mes" stroke={theme.danger} strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function CarteraObjetivos({ periodo, onPeriodo, anios, meses, movs, grupoA, metas, metasError, fuente, periodoActivo, montoMinimo }: Props) {
  const ultimo = meses[meses.length - 1];
  const mov = movs.find((m) => m.mes === ultimo);
  const ga = grupoA.find((g) => g.mes === ultimo);
  const nombreMes = mov?.label ?? `${MESES_ES[periodo.mes]} ${periodo.anio}`;

  const meta = metas[ultimo ?? periodo.mes] ?? null;
  const pctActivos = mov && meta ? (mov.cierre / meta) * 100 : null;
  const pctA = ga?.pctComprando != null ? (ga.pctComprando / META_A_PCT) * 100 : null;
  const conMeta = meses.filter((m) => metas[m] != null);
  const cumplieron = conMeta.filter((m) => (movs.find((x) => x.mes === m)?.cierre ?? 0) >= metas[m]!).length;
  const elegirMes = (mes: number) => onPeriodo({ ...periodo, mes, modo: 'mes' });

  const entran = mov ? mov.ids.altas.length + mov.ids.react.length : 0;

  return (
    <div className="flex flex-col gap-4">
      <SelectorPeriodo periodo={periodo} onPeriodo={onPeriodo} anios={anios} />

      {metasError && (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-200">
          No se pudieron leer las metas de clientes activos del tablero de Odoo: el cumplimiento no se puede calcular por ahora.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        <Panel
          titulo="Objetivo principal: clientes activos"
          fuente={fuente}
          periodo={`${periodoActivo} días hasta el cierre de cada mes; el mes en curso, a la fecha de corte`}
          logica={`compraron ${formatCompactCurrency(montoMinimo)} o más en el período. Meta: tablero de Odoo "Reunión de equipo de gestión", fila Cliente Activo de la hoja ${periodo.anio}. El cumplimiento es mensual.`}
        >
          <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <p className="text-5xl font-bold leading-none tabular-nums text-slate-100">{mov ? formatNumber(mov.cierre) : '—'}</p>
              <p className="mt-2 text-xs text-slate-400">clientes activos</p>
            </div>
            <div>
              <p className="text-3xl font-bold leading-none tabular-nums text-slate-200">{meta !== null ? formatNumber(meta) : '—'}</p>
              <p className="mt-2 text-xs text-slate-400">meta mensual</p>
            </div>
            <Estado pct={pctActivos} sinDatos={mov ? 'Sin meta cargada' : 'Sin datos'} />
          </div>
          <div className="mt-4 flex flex-wrap justify-between gap-3 text-sm text-slate-300">
            <span>
              Cumplimiento de {nombreMes}: <strong className={semaforo(pctActivos).texto}>{pctTxt(pctActivos)}</strong>
            </span>
            {mov && meta !== null && <span>{mov.cierre >= meta ? 'meta superada' : `faltan ${formatNumber(meta - mov.cierre)}`}</span>}
          </div>
          <BarraCumplimiento pct={pctActivos} />
          <p className="mt-2 text-xs text-slate-400">
            {!mov
              ? 'Todavía no hay ventas en este período.'
              : periodo.modo === 'mes'
                ? 'Se mide el mes, sin acumular.'
                : `Meses que cumplieron en el período: ${cumplieron} de ${conMeta.length}. Arriba se ve el último mes.`}
          </p>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel
            titulo="Objetivo: clientes A que compran"
            fuente={fuente}
            periodo="A según las ventas de 12 meses a cada cierre"
            logica={`A = dentro del 80% de las ventas y con compras en ${MESES_MIN_A} meses o más. Compra = tiene una compra en los últimos ${periodoActivo} días. Meta propuesta: ${META_A_PCT}%.`}
          >
            <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="text-5xl font-bold leading-none tabular-nums text-slate-100">{ga?.pctComprando != null ? `${Math.round(ga.pctComprando)}%` : '—'}</p>
                <p className="mt-2 text-xs text-slate-400">{ga ? `${ga.filas.comprando.length} de ${ga.cierre} clientes A` : 'clientes A que compran'}</p>
              </div>
              <div>
                <p className="text-3xl font-bold leading-none tabular-nums text-slate-200">{META_A_PCT}%</p>
                <p className="mt-2 text-xs text-slate-400">meta mensual</p>
              </div>
              <Estado pct={pctA} />
            </div>
            <p className="mt-4 text-sm text-slate-300">
              Cumplimiento de {nombreMes}: <strong className={semaforo(pctA).texto}>{pctTxt(pctA)}</strong>
            </p>
            <BarraCumplimiento pct={pctA} />
          </Panel>

          <Panel titulo="Balance del mes: clientes activos" fuente={fuente} periodo={nombreMes} logica="entran = altas + reactivados; salen = los que dejan de ser activos.">
            <div className="mt-4 flex flex-wrap items-end gap-8">
              <div>
                <p className="text-3xl font-bold tabular-nums text-status-green">{mov ? conSigno(entran) : '—'}</p>
                <p className="text-xs text-slate-400">entran</p>
              </div>
              <div>
                <p className="text-3xl font-bold tabular-nums text-status-yellow">{mov ? conSigno(-mov.ids.bdorm.length) : '—'}</p>
                <p className="text-xs text-slate-400">salen</p>
              </div>
              <div>
                <p className={`text-4xl font-bold tabular-nums ${colorNeto(mov?.neto ?? 0)}`}>{mov ? conSigno(mov.neto) : '—'}</p>
                <p className="text-xs text-slate-400">balance</p>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel
          titulo="Cumplimiento mensual: clientes activos"
          fuente={fuente}
          periodo={`cada mes de ${periodo.anio}`}
          logica="activos al cierre dividido la meta del mes. Tocá una barra para ver ese mes."
        >
          <BarrasMensuales
            meses={meses}
            onMes={elegirMes}
            barras={MESES_ES.map((_, i) => {
              const m = movs.find((x) => x.mes === i);
              const mt = metas[i];
              return { valor: m ? formatNumber(m.cierre) : '—', pct: m && mt ? (m.cierre / mt) * 100 : null };
            })}
          />
        </Panel>
        <Panel
          titulo="Cumplimiento mensual: clientes A que compran"
          fuente={fuente}
          periodo={`cada mes de ${periodo.anio}`}
          logica={`porcentaje de clientes A que compran dividido ${META_A_PCT}%. Tocá una barra para ver ese mes.`}
        >
          <BarrasMensuales
            meses={meses}
            onMes={elegirMes}
            barras={MESES_ES.map((_, i) => {
              const p = grupoA.find((x) => x.mes === i)?.pctComprando ?? null;
              return { valor: p === null ? '—' : `${Math.round(p)}%`, pct: p === null ? null : (p / META_A_PCT) * 100 };
            })}
          />
        </Panel>
      </div>

      {movs.length > 0 && (
        <Panel
          titulo="Clientes activos por mes vs. promedio acumulado"
          fuente={fuente}
          periodo={`cierres de ${periodo.anio}; el mes en curso, a la fecha de corte`}
          logica="activos a cada cierre y su promedio desde enero; la línea de meta es la de cada mes en Odoo."
        >
          <ActivosPorMesChart movs={movs} metas={metas} />
        </Panel>
      )}
    </div>
  );
}
