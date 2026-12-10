import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { TOLERANCIA_INDICE_MIX, indiceMixDelPeriodo } from '@/lib/tablero-central/resolvers/calculos-comercial';
import { ETIQUETA, estadoDe } from '@/lib/tablero-central/semaforo';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const pesos = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);
const num = (v: number, dec = 2) => v.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

type Datos = Parameters<typeof indiceMixDelPeriodo>[0];

/** Evolutivo mensual del índice a mix constante: una línea con la referencia en 100% y el detalle de cada mes al lado. */
export default function IndiceMixEvolutivo({ data, nMeses, year }: { data: Datos; nMeses: number; year: number }) {
  const chartTheme = useChartTheme();
  const color = { verde: chartTheme.secondary, amarillo: chartTheme.warn, rojo: chartTheme.danger, 'sin-dato': chartTheme.mutedBar };
  const filas = MESES.slice(0, nMeses).map((mes, i) => {
    const r = indiceMixDelPeriodo(data, [i]);
    const valor = r.indice === null ? null : r.indice * 100;
    return { mes, mesLargo: `${MESES_LARGO[i]} ${year}`, valor, real: r.real, objetivo: r.objetivo, estado: estadoDe({ direccion: '+', tolerancia: TOLERANCIA_INDICE_MIX }, valor, 100) };
  });
  const conDato = filas.filter((f) => f.valor !== null);
  if (conDato.length === 0) return null;
  const valores = conDato.map((f) => f.valor as number);
  const dominio: [number, number] = [Math.floor(Math.min(...valores, 100) - 3), Math.ceil(Math.max(...valores, 100) + 3)];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-medium text-slate-300">Índice a mix constante · evolutivo mensual</h3>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={filas} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
            <XAxis dataKey="mes" stroke={chartTheme.axis} fontSize={11} />
            <YAxis stroke={chartTheme.axis} fontSize={11} domain={dominio} tickFormatter={(v) => `${v}%`} width={44} />
            <ReferenceLine y={100} stroke={chartTheme.axisSecondary} strokeDasharray="4 4" label={{ value: '100%', fill: chartTheme.axisSecondary, fontSize: 10, position: 'insideTopRight' }} />
            <Tooltip
              contentStyle={{ background: chartTheme.tooltipBg, border: `1px solid ${chartTheme.tooltipBorder}`, borderRadius: 8 }}
              labelStyle={{ color: chartTheme.tooltipText }}
              itemStyle={{ color: chartTheme.tooltipText }}
              formatter={(v: number) => [`${num(v)}%`, 'Índice']}
            />
            <Line
              type="monotone"
              dataKey="valor"
              stroke={chartTheme.primary}
              strokeWidth={2}
              connectNulls
              isAnimationActive={false}
              dot={(p: { cx?: number; cy?: number; index?: number }) => {
                const f = filas[p.index ?? 0];
                if (!f || f.valor === null || p.cx === undefined || p.cy === undefined) return <g key={p.index} />;
                return <circle key={p.index} cx={p.cx} cy={p.cy} r={5} fill={color[f.estado]} stroke={chartTheme.tooltipBg} strokeWidth={1} />;
              }}
            />
          </LineChart>
        </ResponsiveContainer>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-slate-300">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500">
                <th className="p-1.5 text-left font-medium">Mes</th>
                <th className="p-1.5 text-right font-medium">Índice</th>
                <th className="p-1.5 text-right font-medium">Plan al ticket real</th>
                <th className="p-1.5 text-right font-medium">Plan al ticket objetivo</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.mes} className="border-b border-slate-800/60">
                  <td className="p-1.5">{f.mesLargo}</td>
                  <td className="p-1.5 text-right font-semibold tabular-nums" style={{ color: color[f.estado] }} title={ETIQUETA[f.estado]}>
                    {f.valor === null ? '—' : `${num(f.valor)}%`}
                  </td>
                  <td className="p-1.5 text-right tabular-nums">{f.valor === null ? '—' : pesos(f.real)}</td>
                  <td className="p-1.5 text-right tabular-nums">{f.valor === null ? '—' : pesos(f.objetivo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-[10px] text-slate-500">Cada punto es el índice de ese mes con su plan y sus tickets; verde desde 100%, amarillo hasta 95%, rojo por debajo. Siempre muestra todos los meses: no cambia con el selector de período.</p>
    </div>
  );
}
