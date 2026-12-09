import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { formatValue as fmt } from './format';

const fmtFull = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

interface Props {
  nMeses: number;
  sillones: number[];
  colchones: number[];
  block: number[];
  reventa: number[];
  /** Scrap, Materia Prima y Servicios: lo que falta para llegar al total sin flete. */
  otros: number[];
}

/** Mix real de facturación $ por categoría, apilado por mes: las mismas cifras de las tarjetas (sin recargo de flete) más «Otros», así la barra suma el Total sin flete. */
export default function FacturacionMixChart({ nMeses, sillones, colchones, block, reventa, otros }: Props) {
  const chartTheme = useChartTheme();
  const data = MESES.slice(0, nMeses).map((mes, i) => ({
    mes,
    Sillones: sillones[i] ?? 0,
    Colchones: colchones[i] ?? 0,
    Block: block[i] ?? 0,
    Reventa: reventa[i] ?? 0,
    Otros: otros[i] ?? 0,
    Total: (sillones[i] ?? 0) + (colchones[i] ?? 0) + (block[i] ?? 0) + (reventa[i] ?? 0) + (otros[i] ?? 0),
  }));
  const colores = [chartTheme.primary, chartTheme.secondary, chartTheme.warn, chartTheme.mutedBar, chartTheme.grid];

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
            formatter={(value: number, name: string) => [fmtFull(value), name]}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {['Sillones', 'Colchones', 'Block', 'Reventa', 'Otros'].map((k, i) => (
            <Bar key={k} dataKey={k} stackId="mix" fill={colores[i]} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <p className="text-[10px] text-slate-500">Sin el recargo de flete. Cada barra suma el «Total facturado $» sin flete del mes (las cuatro categorías + Otros: Scrap, Materia Prima y Servicios). Pasá el mouse para ver el monto completo y el total del mes.</p>
    </div>
  );
}
