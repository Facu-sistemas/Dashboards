import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { MESES_ES, type CarteraRecord, type MovimientoMes } from './cartera-clientes-calc';

/** Compradores del mes (cualquier monto, mes calendario) contra clientes activos al cierre. */
export default function CarteraEvolucion({ movs, records }: { movs: MovimientoMes[]; records: CarteraRecord[] }) {
  const theme = useChartTheme();
  const data = useMemo(
    () =>
      movs.map((m) => ({
        label: MESES_ES[m.mes]!.slice(0, 3).toLowerCase(),
        compradores: new Set(records.filter((r) => r[1].startsWith(m.key) && r[1] <= m.closeDs).map((r) => r[0])).size,
        activos: m.cierre,
      })),
    [movs, records]
  );
  return (
    <div className="mt-4">
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
          <XAxis dataKey="label" stroke={theme.axis} fontSize={12} />
          <YAxis stroke={theme.axis} fontSize={12} allowDecimals={false} />
          <Tooltip
            contentStyle={{ background: theme.tooltipBg, border: `1px solid ${theme.tooltipBorder}`, borderRadius: 8 }}
            labelStyle={{ color: theme.tooltipText }}
            itemStyle={{ color: theme.tooltipText }}
          />
          <Legend />
          <Line type="linear" dataKey="compradores" name="Compradores del mes" stroke={theme.axisSecondary} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
          <Line type="linear" dataKey="activos" name="Clientes activos" stroke={theme.secondary} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
