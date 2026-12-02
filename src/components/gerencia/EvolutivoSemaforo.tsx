import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { formatValue as fmt } from './format';
import { CLASES_ESTADO, ETIQUETA_ESTADO, estadoDe, type EstadoSemaforo } from './semaforo';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

interface Props {
  title: string;
  year: number;
  real: number[];
  /** Objetivo mensual completo (Ene..Dic) de la planilla de gestión. */
  objetivo: number[];
  diasTranscurridos: number[];
  diasTotal: number[];
  nMeses: number;
  format?: 'currency' | 'number';
  /** Unidad para el faltante, p.ej. "u" o "kg". */
  unidad?: string;
}

interface Fila {
  i: number;
  mes: string;
  mesLargo: string;
  real: number;
  objetivo: number;
  /** % de cumplimiento contra el objetivo prorrateado a días hábiles transcurridos (en meses cerrados = contra el objetivo completo). */
  pct: number | null;
  desvio: number | null;
  estado: EstadoSemaforo;
  /** Lo que falta para llegar al 100% del objetivo del mes completo; null si el mes todavía no empezó. */
  faltante: number | null;
  enCurso: boolean;
}

/**
 * Evolutivo mensual con semáforo: barras de cada mes (verde cumple, amarillo
 * alerta, rojo no cumple) con la línea del objetivo, y a la derecha el detalle
 * por mes (real, objetivo, desvío, estado y lo que faltó para el 100%). Siempre
 * muestra todos los meses: no cambia con el selector de mes/período.
 */
export default function EvolutivoSemaforo({ title, year, real, objetivo, diasTranscurridos, diasTotal, nMeses, format = 'number', unidad }: Props) {
  const chartTheme = useChartTheme();
  const color: Record<EstadoSemaforo, string> = {
    cumple: chartTheme.secondary,
    alerta: chartTheme.warn,
    'no-cumple': chartTheme.danger,
    'sin-dato': chartTheme.mutedBar,
  };

  const filas: Fila[] = MESES.slice(0, nMeses).map((mes, i) => {
    const dt = diasTranscurridos[i] ?? 0;
    const dm = diasTotal[i] ?? 0;
    const obj = objetivo[i] ?? 0;
    const r = real[i] ?? 0;
    const objProrr = dm > 0 ? obj * (dt / dm) : 0;
    const pct = objProrr > 0 ? (r / objProrr) * 100 : null;
    return {
      i,
      mes,
      mesLargo: `${MESES_LARGO[i]} ${year}`,
      real: r,
      objetivo: obj,
      pct,
      desvio: pct === null ? null : pct - 100,
      estado: estadoDe(pct),
      faltante: dt > 0 && obj > 0 ? Math.max(0, obj - r) : null,
      enCurso: dt > 0 && dt < dm,
    };
  });

  const hayObjetivo = objetivo.some((v) => v > 0);
  const sufijo = unidad ? ` ${unidad}` : '';

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="mb-3 text-sm font-medium text-slate-200">
        {title} · Tendencia y valores por mes
      </h3>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart data={filas} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
              <XAxis dataKey="mes" stroke={chartTheme.axis} fontSize={11} />
              <YAxis stroke={chartTheme.axis} fontSize={11} tickFormatter={(v) => fmt(Number(v), format)} width={format === 'currency' ? 56 : 48} />
              <Tooltip
                contentStyle={{ background: chartTheme.tooltipBg, border: `1px solid ${chartTheme.tooltipBorder}`, borderRadius: 8 }}
                labelStyle={{ color: chartTheme.tooltipText }}
                itemStyle={{ color: chartTheme.tooltipText }}
                formatter={(value: number, name: string) => [fmt(value, format), name]}
                labelFormatter={(_l, payload) => payload?.[0]?.payload?.mesLargo ?? ''}
              />
              <Legend
                payload={[
                  { value: 'Cumple', type: 'square', color: color.cumple },
                  { value: 'Alerta', type: 'square', color: color.alerta },
                  { value: 'No cumple', type: 'square', color: color['no-cumple'] },
                  ...(hayObjetivo ? [{ value: 'Objetivo', type: 'plainline' as const, color: chartTheme.axisSecondary, payload: { strokeDasharray: '5 4' } }] : []),
                ]}
              />
              <Bar dataKey="real" name="Real" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {filas.map((f) => (
                  <Cell key={f.i} fill={color[f.estado]} />
                ))}
              </Bar>
              {hayObjetivo && (
                <Line type="monotone" dataKey="objetivo" name="Objetivo" stroke={chartTheme.axisSecondary} strokeDasharray="5 4" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="max-h-[320px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-1.5 text-left font-semibold">Mes</th>
                <th className="py-1.5 text-right font-semibold">Real</th>
                <th className="py-1.5 text-right font-semibold">Objetivo</th>
                <th className="py-1.5 text-right font-semibold">Desvío</th>
                <th className="py-1.5 pl-2 text-left font-semibold">Estado</th>
                <th className="py-1.5 text-right font-semibold">Faltante</th>
              </tr>
            </thead>
            <tbody>
              {[...filas].reverse().map((f) => {
                const c = CLASES_ESTADO[f.estado];
                return (
                  <tr key={f.i} className="border-t border-slate-800">
                    <td className="py-1.5 pr-2 font-medium text-slate-200">
                      {f.mesLargo}
                      {f.enCurso && <span className="ml-1 text-[10px] font-normal text-slate-500">(en curso)</span>}
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-slate-200">{fmt(f.real, format)}</td>
                    <td className="py-1.5 text-right tabular-nums text-slate-400">{hayObjetivo ? fmt(f.objetivo, format) : '—'}</td>
                    <td className={`py-1.5 text-right tabular-nums ${c.text}`}>{f.desvio === null ? '—' : `${f.desvio >= 0 ? '+' : ''}${f.desvio.toFixed(1)}%`}</td>
                    <td className="py-1.5 pl-2">
                      <span className={`inline-flex items-center gap-1.5 font-medium ${c.text}`}>
                        <span className={`h-2 w-2 rounded-full ${c.dot}`} />
                        {ETIQUETA_ESTADO[f.estado]}
                      </span>
                    </td>
                    <td className={`py-1.5 text-right tabular-nums ${f.faltante ? 'text-status-red' : 'text-slate-500'}`}>
                      {f.faltante === null ? '—' : f.faltante > 0 ? `${fmt(f.faltante, format)}${sufijo}` : '✓'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] text-slate-500">
            Desvío y estado: real contra el objetivo prorrateado a días hábiles transcurridos (en meses cerrados, el objetivo completo). Faltante: lo que faltó (o falta) para el 100% del objetivo del mes completo.
          </p>
        </div>
      </div>
    </div>
  );
}
