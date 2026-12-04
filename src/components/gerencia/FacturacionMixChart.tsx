import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { formatValue as fmt } from './format';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

interface Props {
  nMeses: number;
  sillones: number[];
  colchones: number[];
  block: number[];
  reventa: number[];
}

/** Mix real de facturación $ por categoría, apilado por mes (mismos datos que los gráficos individuales; el flete no entra). */
export default function FacturacionMixChart({ nMeses, sillones, colchones, block, reventa }: Props) {
  const chartTheme = useChartTheme();
  const data = MESES.slice(0, nMeses).map((mes, i) => ({
    mes,
    Sillones: sillones[i] ?? 0,
    Colchones: colchones[i] ?? 0,
    Block: block[i] ?? 0,
    Reventa: reventa[i] ?? 0,
  }));
  const colores = [chartTheme.primary, chartTheme.secondary, chartTheme.warn, chartTheme.mutedBar];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-medium text-slate-300">Mix real por categoría ($)</h3>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
          <XAxis dataKey="mes" stroke={chartTheme.axis} fontSize={11} />
          <YAxis stroke={chartTheme.axis} fontSize={11} tickFormatter={(v) => fmt(Number(v), 'currency')} width={56} />
          <Tooltip
            contentStyle={{ background: chartTheme.tooltipBg, border: `1px solid ${chartTheme.tooltipBorder}`, borderRadius: 8 }}
            labelStyle={{ color: chartTheme.tooltipText }}
            itemStyle={{ color: chartTheme.tooltipText }}
            formatter={(value: number) => fmt(value, 'currency')}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {['Sillones', 'Colchones', 'Block', 'Reventa'].map((k, i) => (
            <Bar key={k} dataKey={k} stackId="mix" fill={colores[i]} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <p className="text-[10px] text-slate-500">Sin flete. Mismo real $ facturado (sin IVA, neto de notas de crédito) que las tarjetas.</p>
    </div>
  );
}
